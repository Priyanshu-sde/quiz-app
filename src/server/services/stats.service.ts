import { prisma } from "@/lib/prisma";
import { confidenceFor, RATING } from "@/lib/rating/config";
import { pct } from "@/lib/utils";

// Mastery banding shared by the analytics views.
export function masteryBand(accuracy: number): {
  label: "Mastered" | "Proficient" | "Learning" | "Weak";
  key: "mastered" | "proficient" | "learning" | "weak";
} {
  if (accuracy >= 80) return { label: "Mastered", key: "mastered" };
  if (accuracy >= 60) return { label: "Proficient", key: "proficient" };
  if (accuracy >= 40) return { label: "Learning", key: "learning" };
  return { label: "Weak", key: "weak" };
}

const DAY_MS = 86_400_000;

export async function getDashboard(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });

  const [history, attempts, recentQuizzes, topicStats] = await Promise.all([
    prisma.ratingHistory.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
      select: { newRating: true, createdAt: true, delta: true },
    }),
    prisma.quizAttempt.findMany({
      where: { userId },
      select: {
        isCorrect: true,
        solveMs: true,
        question: {
          select: { difficulty: true, subject: { select: { name: true } } },
        },
      },
    }),
    prisma.quiz.findMany({
      where: { userId, status: "COMPLETED" },
      orderBy: { completedAt: "desc" },
      take: 8,
      select: {
        id: true,
        type: true,
        ratingBefore: true,
        ratingAfter: true,
        completedAt: true,
        _count: { select: { attempts: true } },
      },
    }),
    prisma.userTopicStat.findMany({
      where: { userId, seen: { gte: 1 } },
      include: { topic: { select: { name: true, subject: { select: { name: true } } } } },
    }),
  ]);

  const total = attempts.length;
  const correct = attempts.filter((a) => a.isCorrect).length;
  const solvedDifficulties = attempts.filter((a) => a.isCorrect).map((a) => a.question.difficulty);
  const avgDifficulty =
    solvedDifficulties.length > 0
      ? Math.round(solvedDifficulties.reduce((s, d) => s + d, 0) / solvedDifficulties.length)
      : 0;

  // Subject-wise performance.
  const bySubject = new Map<string, { seen: number; correct: number }>();
  for (const a of attempts) {
    const name = a.question.subject.name;
    const e = bySubject.get(name) ?? { seen: 0, correct: 0 };
    e.seen++;
    if (a.isCorrect) e.correct++;
    bySubject.set(name, e);
  }
  const subjectPerformance = Array.from(bySubject.entries()).map(([name, v]) => ({
    subject: name,
    seen: v.seen,
    accuracy: pct(v.correct, v.seen),
  }));

  const rankedTopics = topicStats
    .map((t) => ({
      topic: t.topic.name,
      subject: t.topic.subject.name,
      accuracy: Math.round(t.emaAccuracy * 100),
      seen: t.seen,
    }))
    .sort((a, b) => a.accuracy - b.accuracy);

  return {
    user: {
      userId: user.userId,
      name: user.name,
      rating: user.rating,
      status: user.status,
      quizCount: user.quizCount,
      introDone: user.introDone,
    },
    confidence: confidenceFor(user.quizCount),
    calibrationTarget: RATING.CALIBRATION_QUIZZES,
    ratingHistory: history.map((h) => ({
      rating: h.newRating,
      delta: h.delta,
      at: h.createdAt.toISOString(),
    })),
    totalSolved: correct,
    totalAttempts: total,
    accuracy: pct(correct, total),
    avgDifficulty,
    subjectPerformance,
    weakTopics: rankedTopics.slice(0, 5),
    strongTopics: [...rankedTopics].reverse().slice(0, 5),
    recentQuizzes: recentQuizzes.map((q) => ({
      id: q.id,
      type: q.type,
      ratingBefore: q.ratingBefore,
      ratingAfter: q.ratingAfter,
      questions: q._count.attempts,
      completedAt: q.completedAt?.toISOString() ?? null,
    })),
  };
}

// ---------------------------------------------------------------------------
// Knowledge graph — the per-topic/subject mastery the adaptive engine tracks,
// surfaced to the user. `weight` mirrors how much the engine will emphasise a
// topic in future quizzes: weakness × interview frequency.
// ---------------------------------------------------------------------------

export interface KnowledgeTopic {
  topic: string;
  mastery: number | null; // emaAccuracy %, null if never seen
  seen: number;
  frequency: number;
  band: ReturnType<typeof masteryBand>["key"] | "unseen";
  weight: number; // 0..100 — next-quiz emphasis
  daysSince: number | null;
}

export async function getKnowledgeGraph(userId: string) {
  const [subjects, stats] = await Promise.all([
    prisma.subject.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        topics: {
          orderBy: { name: "asc" },
          select: { id: true, name: true, frequencyScore: true },
        },
      },
    }),
    prisma.userTopicStat.findMany({
      where: { userId },
      select: { topicId: true, emaAccuracy: true, seen: true, lastSeenAt: true },
    }),
  ]);

  const now = Date.now();
  const statMap = new Map(stats.map((s) => [s.topicId, s]));

  const graph = subjects
    .map((s) => {
      const topics: KnowledgeTopic[] = s.topics.map((t) => {
        const st = statMap.get(t.id);
        const seen = st?.seen ?? 0;
        const ema = st ? st.emaAccuracy : 0.5; // unseen treated as mid for weighting
        const mastery = st ? Math.round(st.emaAccuracy * 100) : null;
        const weight = Math.round((1 - ema) * (t.frequencyScore / 100) * 100);
        return {
          topic: t.name,
          mastery,
          seen,
          frequency: t.frequencyScore,
          band: st ? masteryBand(Math.round(st.emaAccuracy * 100)).key : "unseen",
          weight,
          daysSince:
            st?.lastSeenAt != null
              ? Math.floor((now - st.lastSeenAt.getTime()) / DAY_MS)
              : null,
        };
      });

      const seenTopics = topics.filter((t) => t.mastery !== null);
      const subjectMastery = seenTopics.length
        ? Math.round(seenTopics.reduce((a, t) => a + (t.mastery ?? 0), 0) / seenTopics.length)
        : null;

      return {
        subject: s.name,
        subjectMastery,
        coveredTopics: seenTopics.length,
        totalTopics: topics.length,
        // Highest-weight topics first so the user sees what the engine prioritises.
        topics: topics.sort((a, b) => b.weight - a.weight),
      };
    })
    .filter((s) => s.totalTopics > 0);

  return { graph };
}

export async function getPlatformAnalytics() {
  const [questionAgg, userCount, subjectCount, topicCount, ratings] = await Promise.all([
    prisma.question.aggregate({
      _count: { _all: true },
      _sum: { timesServed: true, timesCorrect: true },
    }),
    prisma.user.count(),
    prisma.subject.count(),
    prisma.topic.count(),
    prisma.user.findMany({ select: { rating: true } }),
  ]);

  const served = questionAgg._sum.timesServed ?? 0;
  const correct = questionAgg._sum.timesCorrect ?? 0;

  // Difficulty-accuracy buckets.
  const buckets = await prisma.$queryRawUnsafe<
    { bucket: number; served: bigint; correct: bigint }[]
  >(
    `SELECT (difficulty/500)*500 AS bucket,
            SUM("timesServed")::bigint AS served,
            SUM("timesCorrect")::bigint AS correct
       FROM questions
      WHERE "timesServed" > 0
      GROUP BY bucket ORDER BY bucket`,
  );

  // Rating distribution histogram (500-wide bins).
  const dist = new Map<number, number>();
  for (const r of ratings) {
    const bin = Math.floor(r.rating / 500) * 500;
    dist.set(bin, (dist.get(bin) ?? 0) + 1);
  }

  return {
    totals: {
      questions: questionAgg._count._all,
      users: userCount,
      subjects: subjectCount,
      topics: topicCount,
      served,
    },
    correctRate: pct(correct, served),
    incorrectRate: served > 0 ? 100 - pct(correct, served) : 0,
    difficultyAccuracy: buckets.map((b) => ({
      difficulty: Number(b.bucket),
      accuracy: pct(Number(b.correct), Number(b.served)),
      served: Number(b.served),
    })),
    ratingDistribution: Array.from(dist.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([bin, count]) => ({ bin, count })),
  };
}

// ---------------------------------------------------------------------------
// Learner analytics — deep subject- and topic-level progress for the user.
// ---------------------------------------------------------------------------

const DIFFICULTY_BANDS: [string, number, number][] = [
  ["<1000", 0, 999],
  ["1000–1499", 1000, 1499],
  ["1500–1999", 1500, 1999],
  ["2000–2499", 2000, 2499],
  ["2500+", 2500, Infinity],
];

export async function getLearnerAnalytics(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });

  const [attempts, topicStats, quizzes, history] = await Promise.all([
    prisma.quizAttempt.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
      select: {
        isCorrect: true,
        solveMs: true,
        createdAt: true,
        quizId: true,
        question: {
          select: {
            difficulty: true,
            subject: { select: { name: true } },
            topic: { select: { name: true } },
          },
        },
      },
    }),
    prisma.userTopicStat.findMany({
      where: { userId, seen: { gte: 1 } },
      include: {
        topic: {
          select: {
            name: true,
            frequencyScore: true,
            subject: { select: { name: true } },
          },
        },
      },
    }),
    prisma.quiz.findMany({
      // Practice sessions feed accuracy/topic stats but never move rating, so
      // they're excluded from the rating-vs-accuracy trend.
      where: { userId, status: "COMPLETED", type: { not: "PRACTICE" } },
      orderBy: { completedAt: "asc" },
      select: { id: true, ratingAfter: true, type: true, completedAt: true },
    }),
    prisma.ratingHistory.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
      select: { newRating: true, delta: true, createdAt: true },
    }),
  ]);

  const total = attempts.length;
  const correct = attempts.filter((a) => a.isCorrect).length;
  const timed = attempts.filter((a) => a.solveMs > 0);
  const avgSolveMs = timed.length
    ? Math.round(timed.reduce((s, a) => s + a.solveMs, 0) / timed.length)
    : 0;
  const solvedDiffs = attempts.filter((a) => a.isCorrect).map((a) => a.question.difficulty);
  const avgDifficulty = solvedDiffs.length
    ? Math.round(solvedDiffs.reduce((s, d) => s + d, 0) / solvedDiffs.length)
    : 0;

  // Subject-wise rollup.
  type Roll = { attempts: number; correct: number; diffSum: number; msSum: number; msCount: number };
  const subj = new Map<string, Roll>();
  for (const a of attempts) {
    const name = a.question.subject.name;
    const r = subj.get(name) ?? { attempts: 0, correct: 0, diffSum: 0, msSum: 0, msCount: 0 };
    r.attempts++;
    if (a.isCorrect) r.correct++;
    r.diffSum += a.question.difficulty;
    if (a.solveMs > 0) {
      r.msSum += a.solveMs;
      r.msCount++;
    }
    subj.set(name, r);
  }
  const subjectStats = Array.from(subj.entries())
    .map(([subject, r]) => ({
      subject,
      attempts: r.attempts,
      correct: r.correct,
      accuracy: pct(r.correct, r.attempts),
      avgDifficulty: Math.round(r.diffSum / r.attempts),
      avgSolveMs: r.msCount ? Math.round(r.msSum / r.msCount) : 0,
    }))
    .sort((a, b) => b.attempts - a.attempts);

  // Topic-wise rollup (uses EMA accuracy from UserTopicStat).
  const now = Date.now();
  const topics = topicStats
    .map((t) => {
      const accuracy = Math.round(t.emaAccuracy * 100);
      const daysSince = t.lastSeenAt
        ? Math.floor((now - t.lastSeenAt.getTime()) / DAY_MS)
        : null;
      return {
        topic: t.topic.name,
        subject: t.topic.subject.name,
        seen: t.seen,
        correct: t.correct,
        accuracy,
        frequency: t.topic.frequencyScore,
        daysSince,
        band: masteryBand(accuracy).key,
      };
    })
    .sort((a, b) => a.accuracy - b.accuracy);

  const masteryCounts = { mastered: 0, proficient: 0, learning: 0, weak: 0 };
  for (const t of topics) masteryCounts[t.band]++;

  // Difficulty-band accuracy for this user.
  const difficultyBands = DIFFICULTY_BANDS.map(([label, lo, hi]) => {
    const inBand = attempts.filter(
      (a) => a.question.difficulty >= lo && a.question.difficulty <= hi,
    );
    const c = inBand.filter((a) => a.isCorrect).length;
    return { band: label, attempts: inBand.length, accuracy: pct(c, inBand.length) };
  }).filter((b) => b.attempts > 0);

  // Per-quiz accuracy trend (joined with the resulting rating).
  const byQuiz = new Map<string, { total: number; correct: number }>();
  for (const a of attempts) {
    const e = byQuiz.get(a.quizId) ?? { total: 0, correct: 0 };
    e.total++;
    if (a.isCorrect) e.correct++;
    byQuiz.set(a.quizId, e);
  }
  const accuracyTrend = quizzes
    .map((q, i) => {
      const e = byQuiz.get(q.id);
      if (!e) return null;
      return {
        index: i + 1,
        accuracy: pct(e.correct, e.total),
        rating: q.ratingAfter ?? 0,
      };
    })
    .filter((x): x is { index: number; accuracy: number; rating: number } => x !== null);

  // Activity over the last 14 days.
  const activity: { day: string; count: number }[] = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(now - i * DAY_MS);
    const label = `${d.getMonth() + 1}/${d.getDate()}`;
    const start = new Date(d).setHours(0, 0, 0, 0);
    const end = start + DAY_MS;
    const count = attempts.filter((a) => {
      const t = a.createdAt.getTime();
      return t >= start && t < end;
    }).length;
    activity.push({ day: label, count });
  }

  return {
    user: { name: user.name, rating: user.rating, status: user.status, quizCount: user.quizCount },
    confidence: confidenceFor(user.quizCount),
    summary: {
      totalAttempts: total,
      totalCorrect: correct,
      accuracy: pct(correct, total),
      avgDifficulty,
      avgSolveSec: Math.round(avgSolveMs / 100) / 10,
      topicsCovered: topics.length,
    },
    ratingHistory: history.map((h) => ({ rating: h.newRating, at: h.createdAt.toISOString() })),
    accuracyTrend,
    subjectStats,
    topics,
    masteryCounts,
    difficultyBands,
    activity,
  };
}
