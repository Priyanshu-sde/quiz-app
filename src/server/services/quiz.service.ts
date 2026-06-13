import { prisma } from "@/lib/prisma";
import { RATING } from "@/lib/rating/config";
import { applyQuizRating, type AnsweredQuestion } from "@/lib/rating/elo";
import {
  selectQuestions,
  selectIntroQuestions,
  type QuizStrategy,
  type SelectedQuestion,
} from "@/lib/quiz/selection";
import type { QuizType } from "@prisma/client";

const EMA_ALPHA = 0.3;

async function persistQuiz(
  userId: string,
  type: QuizType,
  targetRating: number,
  questions: SelectedQuestion[],
  filters?: { topicIds?: string[]; subjectIds?: string[] },
) {
  if (questions.length === 0) {
    throw new Error("No approved questions available to build a quiz. Try widening your topic selection or quiz type, or generate & approve more questions.");
  }
  return prisma.quiz.create({
    data: {
      userId,
      type,
      targetRating,
      ratingBefore: targetRating,
      topicFilter: filters?.topicIds ?? [],
      subjectFilter: filters?.subjectIds ?? [],
      questions: {
        create: questions.map((q, i) => ({ questionId: q.id, order: i })),
      },
    },
    select: { id: true },
  });
}

export async function startIntroQuiz(userId: string) {
  const questions = await selectIntroQuestions();
  return persistQuiz(userId, "INTRO", RATING.START, questions);
}

export interface QuizConfig {
  type: QuizStrategy;
  size?: number;
  topicIds?: string[];
  subjectIds?: string[];
}

export async function startQuiz(userId: string, config: QuizConfig) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { rating: true },
  });

  const size = Math.min(
    RATING.MAX_QUIZ_SIZE,
    Math.max(RATING.MIN_QUIZ_SIZE, config.size ?? RATING.QUIZ_SIZE),
  );
  const targetRating =
    config.type === "HARD" ? user.rating + RATING.HARD_OFFSET : user.rating;

  const questions = await selectQuestions(userId, {
    type: config.type,
    rating: user.rating,
    size,
    topicIds: config.topicIds,
    subjectIds: config.subjectIds,
  });

  return persistQuiz(userId, config.type, targetRating, questions, {
    topicIds: config.topicIds,
    subjectIds: config.subjectIds,
  });
}

// Player view — options without the answer key.
export async function getPlayableQuiz(quizId: string, userId: string) {
  const quiz = await prisma.quiz.findFirst({
    where: { id: quizId, userId },
    include: {
      questions: {
        orderBy: { order: "asc" },
        include: {
          question: {
            select: {
              id: true,
              subject: { select: { name: true } },
              topic: { select: { name: true } },
              difficulty: true,
              question: true,
              optionA: true,
              optionB: true,
              optionC: true,
              optionD: true,
            },
          },
        },
      },
    },
  });
  return quiz;
}

// Recap view for an already-COMPLETED quiz. Rebuilds the QuizResult shape from
// stored attempts + the rating-history row so the results page survives the
// Server-Action route refresh (which would otherwise re-run the page and bounce
// a completed quiz to the dashboard) and so results are linkable/refreshable.
export async function getQuizResult(
  quizId: string,
  userId: string,
): Promise<QuizResult | null> {
  const quiz = await prisma.quiz.findFirst({
    where: { id: quizId, userId, status: "COMPLETED" },
    include: {
      attempts: {
        include: {
          question: {
            select: { id: true, correctAnswer: true, explanation: true },
          },
        },
      },
    },
  });
  if (!quiz) return null;

  const history = await prisma.ratingHistory.findFirst({
    where: { userId, quizId },
    orderBy: { createdAt: "desc" },
  });
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { status: true, quizCount: true },
  });

  const breakdown = quiz.attempts.map((a) => ({
    questionId: a.question.id,
    correct: a.isCorrect,
    correctAnswer: a.question.correctAnswer,
    explanation: a.question.explanation,
  }));

  return {
    quizId,
    total: quiz.attempts.length,
    correct: quiz.attempts.filter((a) => a.isCorrect).length,
    oldRating: history?.oldRating ?? quiz.ratingBefore ?? 0,
    newRating: history?.newRating ?? quiz.ratingAfter ?? 0,
    delta: history?.delta ?? 0,
    confidence: history?.confidence ?? 0,
    status: user.status,
    quizCount: user.quizCount,
    durationMs: quiz.durationMs ?? 0,
    breakdown,
  };
}

export interface SubmittedAnswer {
  questionId: string;
  selected: "A" | "B" | "C" | "D" | null;
  solveMs: number;
}

export interface QuizResult {
  quizId: string;
  total: number;
  correct: number;
  oldRating: number;
  newRating: number;
  delta: number;
  confidence: number;
  status: "PROVISIONAL" | "ESTABLISHED";
  quizCount: number;
  durationMs: number;
  breakdown: {
    questionId: string;
    correct: boolean;
    correctAnswer: string;
    explanation: string;
  }[];
}

export async function submitQuiz(
  quizId: string,
  userId: string,
  answers: SubmittedAnswer[],
  durationMs = 0,
): Promise<QuizResult> {
  return prisma.$transaction(async (tx) => {
    const quiz = await tx.quiz.findFirstOrThrow({
      where: { id: quizId, userId, status: "IN_PROGRESS" },
      include: {
        questions: {
          include: {
            question: {
              select: {
                id: true,
                topicId: true,
                difficulty: true,
                correctAnswer: true,
                explanation: true,
              },
            },
          },
        },
      },
    });

    const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    const answerMap = new Map(answers.map((a) => [a.questionId, a]));

    // Pre-fetch topic stats once — avoids a round-trip per question and keeps the
    // interactive transaction well under its timeout on a remote database.
    const topicIds = [...new Set(quiz.questions.map((qq) => qq.question.topicId))];
    const existingStats = await tx.userTopicStat.findMany({
      where: { userId, topicId: { in: topicIds } },
      select: { topicId: true, emaAccuracy: true },
    });
    const statMap = new Map(existingStats.map((s) => [s.topicId, s.emaAccuracy]));

    const graded: AnsweredQuestion[] = [];
    const breakdown: QuizResult["breakdown"] = [];
    let correctCount = 0;

    for (const qq of quiz.questions) {
      const q = qq.question;
      const a = answerMap.get(q.id);
      const selected = a?.selected ?? null;
      const isCorrect = selected === q.correctAnswer;
      if (isCorrect) correctCount++;

      graded.push({ difficulty: q.difficulty, isCorrect });
      breakdown.push({
        questionId: q.id,
        correct: isCorrect,
        correctAnswer: q.correctAnswer,
        explanation: q.explanation,
      });

      // Persist attempt.
      await tx.quizAttempt.upsert({
        where: { quizId_questionId: { quizId, questionId: q.id } },
        create: {
          quizId,
          userId,
          questionId: q.id,
          selected,
          isCorrect,
          solveMs: a?.solveMs ?? 0,
        },
        update: { selected, isCorrect, solveMs: a?.solveMs ?? 0 },
      });

      // Question analytics.
      await tx.question.update({
        where: { id: q.id },
        data: {
          timesServed: { increment: 1 },
          timesCorrect: { increment: isCorrect ? 1 : 0 },
          totalSolveMs: { increment: BigInt(a?.solveMs ?? 0) },
        },
      });

      // Topic stat EMA (read from the pre-fetched map; chain repeats in-memory).
      const prevEma = statMap.get(q.topicId);
      const score = isCorrect ? 1 : 0;
      const newEma =
        prevEma !== undefined
          ? EMA_ALPHA * score + (1 - EMA_ALPHA) * prevEma
          : score * 0.5 + 0.25; // neutral-ish prior
      statMap.set(q.topicId, newEma);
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
    }

    const isIntro = quiz.type === "INTRO";
    const wasProvisional = user.status === "PROVISIONAL";

    const rating = applyQuizRating({
      currentRating: user.rating,
      quizCount: user.quizCount,
      isIntro,
      isProvisional: wasProvisional,
      answers: graded,
    });

    const newQuizCount = user.quizCount + 1;
    const newStatus =
      newQuizCount >= RATING.CALIBRATION_QUIZZES ? "ESTABLISHED" : "PROVISIONAL";

    await tx.user.update({
      where: { id: userId },
      data: {
        rating: rating.newRating,
        quizCount: newQuizCount,
        status: newStatus,
        introDone: user.introDone || isIntro,
      },
    });

    await tx.quiz.update({
      where: { id: quizId },
      data: {
        status: "COMPLETED",
        completedAt: new Date(),
        ratingBefore: rating.oldRating,
        ratingAfter: rating.newRating,
        durationMs,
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
        reason: isIntro ? "intro" : "quiz",
      },
    });

    return {
      quizId,
      total: quiz.questions.length,
      correct: correctCount,
      oldRating: rating.oldRating,
      newRating: rating.newRating,
      delta: rating.delta,
      confidence: rating.confidence,
      status: newStatus,
      quizCount: newQuizCount,
      durationMs,
      breakdown,
    };
  }, { maxWait: 15000, timeout: 30000 });
}
