import { prisma } from "@/lib/prisma";
import { RATING } from "@/lib/rating/config";
import { selectQuestions, type QuizStrategy } from "@/lib/quiz/selection";

// Mirrors the EMA smoothing used by submitQuiz so practice and quizzes move the
// knowledge graph identically.
const EMA_ALPHA = 0.3;

export interface PracticeConfig {
  type: QuizStrategy;
  size?: number;
  topicIds?: string[];
  subjectIds?: string[];
}

export interface PracticeRunnerQuestion {
  id: string;
  difficulty: number;
  question: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctAnswer: "A" | "B" | "C" | "D";
  explanation: string;
  subject: string;
  topic: string;
}

export interface PracticeSession {
  quizId: string;
  questions: PracticeRunnerQuestion[];
}

/**
 * Create a persisted practice session. Same adaptive selection as a real quiz,
 * stored as a Quiz row of type PRACTICE so every answer can be recorded and fed
 * back into the user's knowledge graph. Returns the full question rows (incl. the
 * answer key + explanation) so the runner can reveal feedback immediately.
 */
export async function startPracticeSession(
  userId: string,
  config: PracticeConfig,
): Promise<PracticeSession> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { rating: true },
  });

  const size = Math.min(
    RATING.MAX_QUIZ_SIZE,
    Math.max(RATING.MIN_QUIZ_SIZE, config.size ?? RATING.QUIZ_SIZE),
  );

  const selected = await selectQuestions(userId, {
    type: config.type,
    rating: user.rating,
    size,
    topicIds: config.topicIds,
    subjectIds: config.subjectIds,
  });

  if (selected.length === 0) {
    throw new Error(
      "No approved questions available for practice. Try a different type or widen your topics.",
    );
  }

  const quiz = await prisma.quiz.create({
    data: {
      userId,
      type: "PRACTICE",
      // Practice never moves rating; snapshot the rating for reference only and
      // leave ratingBefore/ratingAfter null so it's excluded from rating trends.
      targetRating: user.rating,
      topicFilter: config.topicIds ?? [],
      subjectFilter: config.subjectIds ?? [],
      questions: {
        create: selected.map((q, i) => ({ questionId: q.id, order: i })),
      },
    },
    select: { id: true },
  });

  const rows = await prisma.question.findMany({
    where: { id: { in: selected.map((s) => s.id) } },
    select: {
      id: true,
      difficulty: true,
      question: true,
      optionA: true,
      optionB: true,
      optionC: true,
      optionD: true,
      correctAnswer: true,
      explanation: true,
      subject: { select: { name: true } },
      topic: { select: { name: true } },
    },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));

  const questions: PracticeRunnerQuestion[] = selected
    .map((s) => byId.get(s.id))
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
    .map((r) => ({
      id: r.id,
      difficulty: r.difficulty,
      question: r.question,
      optionA: r.optionA,
      optionB: r.optionB,
      optionC: r.optionC,
      optionD: r.optionD,
      correctAnswer: r.correctAnswer as PracticeRunnerQuestion["correctAnswer"],
      explanation: r.explanation,
      subject: r.subject.name,
      topic: r.topic.name,
    }));

  return { quizId: quiz.id, questions };
}

export interface PracticeAnswerResult {
  isCorrect: boolean;
  correctAnswer: "A" | "B" | "C" | "D";
}

/**
 * Record one practice answer. Persists the attempt, bumps question analytics and
 * updates the topic EMA — exactly like a quiz answer, minus any rating change.
 * Idempotent: re-recording the same (quiz, question) returns the stored verdict
 * without double-counting analytics.
 */
export async function recordPracticeAnswer(
  quizId: string,
  userId: string,
  questionId: string,
  selected: "A" | "B" | "C" | "D" | null,
  solveMs: number,
): Promise<PracticeAnswerResult> {
  return prisma.$transaction(async (tx) => {
    // Validate the session and that the question really belongs to it.
    const link = await tx.quizQuestion.findFirst({
      where: {
        questionId,
        quiz: { id: quizId, userId, type: "PRACTICE", status: "IN_PROGRESS" },
      },
      select: {
        question: { select: { id: true, topicId: true, correctAnswer: true } },
      },
    });
    if (!link) throw new Error("Practice question not found for this session.");
    const q = link.question;
    const correctAnswer = q.correctAnswer as "A" | "B" | "C" | "D";
    const isCorrect = selected === correctAnswer;

    // Idempotency guard — if this question was already recorded, return as-is.
    const existing = await tx.quizAttempt.findUnique({
      where: { quizId_questionId: { quizId, questionId } },
      select: { id: true, isCorrect: true },
    });
    if (existing) {
      return { isCorrect: existing.isCorrect, correctAnswer };
    }

    await tx.quizAttempt.create({
      data: {
        quizId,
        userId,
        questionId,
        selected,
        isCorrect,
        solveMs: Math.max(0, Math.floor(solveMs)),
      },
    });

    await tx.question.update({
      where: { id: questionId },
      data: {
        timesServed: { increment: 1 },
        timesCorrect: { increment: isCorrect ? 1 : 0 },
        totalSolveMs: { increment: BigInt(Math.max(0, Math.floor(solveMs))) },
      },
    });

    // Topic EMA — same update rule as submitQuiz.
    const stat = await tx.userTopicStat.findUnique({
      where: { userId_topicId: { userId, topicId: q.topicId } },
      select: { emaAccuracy: true },
    });
    const score = isCorrect ? 1 : 0;
    const newEma =
      stat !== null
        ? EMA_ALPHA * score + (1 - EMA_ALPHA) * stat.emaAccuracy
        : score * 0.5 + 0.25; // neutral-ish prior
    await tx.userTopicStat.upsert({
      where: { userId_topicId: { userId, topicId: q.topicId } },
      create: {
        userId,
        topicId: q.topicId,
        seen: 1,
        correct: score,
        emaAccuracy: newEma,
        lastSeenAt: new Date(),
      },
      update: {
        seen: { increment: 1 },
        correct: { increment: score },
        emaAccuracy: newEma,
        lastSeenAt: new Date(),
      },
    });

    return { isCorrect, correctAnswer };
  });
}

/** Mark a practice session finished. Safe to call more than once. */
export async function endPracticeSession(
  quizId: string,
  userId: string,
  durationMs: number,
): Promise<void> {
  await prisma.quiz.updateMany({
    where: { id: quizId, userId, type: "PRACTICE", status: "IN_PROGRESS" },
    data: {
      status: "COMPLETED",
      completedAt: new Date(),
      durationMs: Math.max(0, Math.floor(durationMs)),
    },
  });
}
