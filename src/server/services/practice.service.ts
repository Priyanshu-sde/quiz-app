import { prisma } from "@/lib/prisma";
import { RATING } from "@/lib/rating/config";
import { applyQuizRating, type AnsweredQuestion } from "@/lib/rating/elo";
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

export interface PracticeEndResult {
  applied: boolean; // false if nothing was answered (no rating change)
  total: number; // questions answered this session
  correct: number;
  oldRating: number;
  newRating: number;
  delta: number;
  status: "PROVISIONAL" | "ESTABLISHED";
}

/**
 * Finish a practice session and apply its rating impact. Like a quiz, the Elo
 * update is computed once at the end over the recorded answers, the user's
 * rating/quizCount/status are updated, and a RatingHistory row is written.
 * Idempotent: the IN_PROGRESS→COMPLETED guard ensures rating is applied at most
 * once. Sessions with zero answers close without touching rating.
 */
export async function endPracticeSession(
  quizId: string,
  userId: string,
  durationMs: number,
): Promise<PracticeEndResult> {
  return prisma.$transaction(async (tx) => {
    const quiz = await tx.quiz.findFirst({
      where: { id: quizId, userId, type: "PRACTICE", status: "IN_PROGRESS" },
      include: {
        attempts: { include: { question: { select: { difficulty: true } } } },
      },
    });

    const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });

    // Already ended (or not found): report current standing, nothing to apply.
    if (!quiz) {
      return {
        applied: false,
        total: 0,
        correct: 0,
        oldRating: user.rating,
        newRating: user.rating,
        delta: 0,
        status: user.status,
      };
    }

    const dur = Math.max(0, Math.floor(durationMs));
    const graded: AnsweredQuestion[] = quiz.attempts.map((a) => ({
      difficulty: a.question.difficulty,
      isCorrect: a.isCorrect,
    }));
    const correct = graded.filter((g) => g.isCorrect).length;

    // No answers — close the session without a rating change.
    if (graded.length === 0) {
      await tx.quiz.update({
        where: { id: quizId },
        data: { status: "COMPLETED", completedAt: new Date(), durationMs: dur },
      });
      return {
        applied: false,
        total: 0,
        correct: 0,
        oldRating: user.rating,
        newRating: user.rating,
        delta: 0,
        status: user.status,
      };
    }

    const rating = applyQuizRating({
      currentRating: user.rating,
      quizCount: user.quizCount,
      isIntro: false,
      isProvisional: user.status === "PROVISIONAL",
      answers: graded,
    });

    const newQuizCount = user.quizCount + 1;
    const newStatus =
      newQuizCount >= RATING.CALIBRATION_QUIZZES ? "ESTABLISHED" : "PROVISIONAL";

    await tx.user.update({
      where: { id: userId },
      data: { rating: rating.newRating, quizCount: newQuizCount, status: newStatus },
    });

    await tx.quiz.update({
      where: { id: quizId },
      data: {
        status: "COMPLETED",
        completedAt: new Date(),
        ratingBefore: rating.oldRating,
        ratingAfter: rating.newRating,
        durationMs: dur,
      },
    });

    await tx.ratingHistory.create({
      data: {
        userId,
        oldRating: rating.oldRating,
        newRating: rating.newRating,
        delta: rating.delta,
        confidence: rating.confidence,
        quizId,
        reason: "practice",
      },
    });

    return {
      applied: true,
      total: graded.length,
      correct,
      oldRating: rating.oldRating,
      newRating: rating.newRating,
      delta: rating.delta,
      status: newStatus,
    };
  });
}
