import { prisma } from "@/lib/prisma";
import { RATING } from "@/lib/rating/config";
import { repeatReadiness } from "./spaced-repetition";

export interface SelectedQuestion {
  id: string;
  subjectId: string;
  topicId: string;
  difficulty: number;
}

interface ScoredCandidate extends SelectedQuestion {
  score: number;
}

// Quiz strategies the builder can request. INTRO is handled separately.
export type QuizStrategy = "ADAPTIVE" | "WEAK_TOPICS" | "RANDOM" | "HARD" | "NORMAL";

export interface SelectOptions {
  type: QuizStrategy;
  rating: number;
  size?: number;
  topicIds?: string[]; // user-constrained topics (empty/undefined = all)
  subjectIds?: string[]; // user-constrained subjects (empty/undefined = all)
}

// Raw candidate shape pulled from the DB before scoring.
interface PoolQuestion {
  id: string;
  subjectId: string;
  topicId: string;
  difficulty: number;
  frequencyScore: number;
  timesServed: number;
  timesCorrect: number;
}

interface ScoringContext {
  type: QuizStrategy;
  center: number; // difficulty center the quiz aims for
  weakness: Map<string, number>; // topicId -> (1 - emaAccuracy)
  wrongMap: Map<string, { attempts: number; lastSeenAt: Date | null }>;
  now: number;
}

/**
 * Per-question history needed to score a user's candidate pool — already-correct
 * questions (excluded), wrong-answer history (spaced repetition) and topic weakness.
 */
async function loadUserSignals(userId: string) {
  const correct = await prisma.quizAttempt.findMany({
    where: { userId, isCorrect: true },
    select: { questionId: true },
    distinct: ["questionId"],
  });
  const correctIds = new Set(correct.map((c) => c.questionId));

  const wrongAgg = await prisma.quizAttempt.groupBy({
    by: ["questionId"],
    where: { userId, isCorrect: false },
    _count: { _all: true },
    _max: { createdAt: true },
  });
  const wrongMap = new Map(
    wrongAgg.map((w) => [
      w.questionId,
      { attempts: w._count._all, lastSeenAt: w._max.createdAt },
    ]),
  );

  const stats = await prisma.userTopicStat.findMany({
    where: { userId },
    select: { topicId: true, emaAccuracy: true },
  });
  const weakness = new Map(stats.map((s) => [s.topicId, 1 - s.emaAccuracy]));

  return { correctIds, wrongMap, weakness };
}

/** Score one candidate according to the active strategy. */
function scoreCandidate(q: PoolQuestion, ctx: ScoringContext): number {
  const diffGap = Math.abs(q.difficulty - ctx.center);
  const closeness = Math.exp(-(diffGap * diffGap) / (2 * RATING.DIFFICULTY_BAND ** 2));
  const weak = ctx.weakness.get(q.topicId) ?? 0.5; // unknown topics treated as mid-weak
  const freq = q.frequencyScore / 100;
  const correctRate = q.timesServed > 0 ? q.timesCorrect / q.timesServed : 0.6;
  const quality = q.timesServed < 3 ? 0.8 : 0.4 + correctRate * 0.6;

  const wrong = ctx.wrongMap.get(q.id);
  let repeat = 0;
  if (wrong) {
    repeat = repeatReadiness({
      difficulty: q.difficulty,
      userRating: ctx.center,
      attempts: wrong.attempts,
      lastSeenAt: wrong.lastSeenAt,
      now: ctx.now,
    });
    if (repeat < 0.5) repeat -= 1; // not yet due -> deprioritise
  }

  const jitter = Math.random() * 0.15;

  switch (ctx.type) {
    case "RANDOM":
      // Pool already bounds difficulty; choose purely at random within it.
      return Math.random();
    case "WEAK_TOPICS":
      return weak * 2.0 + closeness * 0.6 + repeat * 0.7 + freq * 0.3 + jitter;
    case "HARD":
      // Center is already shifted up; reward closeness to it + frequency + quality.
      return closeness * 1.2 + freq * 0.6 + quality * 0.4 + jitter;
    case "ADAPTIVE":
    case "NORMAL":
    default:
      return (
        closeness * 1.0 +
        weak * 0.8 +
        freq * 0.6 +
        quality * 0.4 +
        repeat * 0.7 +
        jitter
      );
  }
}

/** Build the candidate pool query honoring user filters and a difficulty window. */
async function loadPool(
  center: number,
  correctIds: Set<string>,
  topicIds?: string[],
  subjectIds?: string[],
): Promise<PoolQuestion[]> {
  const band = RATING.DIFFICULTY_BAND * 3;
  return prisma.question.findMany({
    where: {
      status: "APPROVED",
      difficulty: { gte: center - band, lte: center + band },
      id: { notIn: Array.from(correctIds).slice(0, 5000) },
      ...(topicIds && topicIds.length ? { topicId: { in: topicIds } } : {}),
      ...(subjectIds && subjectIds.length ? { subjectId: { in: subjectIds } } : {}),
    },
    select: {
      id: true,
      subjectId: true,
      topicId: true,
      difficulty: true,
      frequencyScore: true,
      timesServed: true,
      timesCorrect: true,
    },
    take: 600,
  });
}

/**
 * Strategy-based quiz builder. Considers difficulty band (shifted for HARD),
 * topic weakness, frequency, quality, spaced repetition and optional user
 * topic/subject filters. ADAPTIVE mixes graph-weighted picks with pure-random
 * exploration (RATING.GRAPH_PORTION).
 */
export async function selectQuestions(
  userId: string,
  opts: SelectOptions,
): Promise<SelectedQuestion[]> {
  const size = opts.size ?? RATING.QUIZ_SIZE;
  const center = opts.type === "HARD" ? opts.rating + RATING.HARD_OFFSET : opts.rating;

  const { correctIds, wrongMap, weakness } = await loadUserSignals(userId);
  let pool = await loadPool(center, correctIds, opts.topicIds, opts.subjectIds);

  // WEAK_TOPICS: restrict to weak topics, falling back to the full pool if thin.
  if (opts.type === "WEAK_TOPICS") {
    const weakPool = pool.filter(
      (q) => (weakness.get(q.topicId) ?? 0.5) >= 1 - RATING.WEAK_TOPIC_THRESHOLD,
    );
    if (weakPool.length >= size) pool = weakPool;
  }

  const ctx: ScoringContext = { type: opts.type, center, weakness, wrongMap, now: Date.now() };

  // ADAPTIVE blends a graph-weighted core with a random exploration slice.
  if (opts.type === "ADAPTIVE") {
    const graphSize = Math.min(size, Math.ceil(size * RATING.GRAPH_PORTION));
    const graphScored = scorePool(pool, { ...ctx, type: "ADAPTIVE" });
    const graphPicks = diversePick(graphScored, graphSize);

    const pickedIds = new Set(graphPicks.map((p) => p.id));
    const randomScored = scorePool(
      pool.filter((q) => !pickedIds.has(q.id)),
      { ...ctx, type: "RANDOM" },
    );
    const randomPicks = diversePick(randomScored, size - graphPicks.length, true);
    return [...graphPicks, ...randomPicks].slice(0, size);
  }

  return diversePick(scorePool(pool, ctx), size, opts.type === "RANDOM");
}

function scorePool(pool: PoolQuestion[], ctx: ScoringContext): ScoredCandidate[] {
  return pool
    .map((q) => ({
      id: q.id,
      subjectId: q.subjectId,
      topicId: q.topicId,
      difficulty: q.difficulty,
      score: scoreCandidate(q, ctx),
    }))
    .sort((a, b) => b.score - a.score);
}

function diversePick(
  candidates: ScoredCandidate[],
  size: number,
  relaxed = false,
): SelectedQuestion[] {
  const maxPerTopic = relaxed ? 2 : 1;
  const maxPerSubject = Math.max(2, Math.ceil(size / 3));

  const picked: SelectedQuestion[] = [];
  const topicCount = new Map<string, number>();
  const subjectCount = new Map<string, number>();

  const tryPick = (relaxTopic: boolean, relaxSubject: boolean) => {
    for (const c of candidates) {
      if (picked.length >= size) break;
      if (picked.find((p) => p.id === c.id)) continue;
      const tc = topicCount.get(c.topicId) ?? 0;
      const sc = subjectCount.get(c.subjectId) ?? 0;
      if (!relaxTopic && tc >= maxPerTopic) continue;
      if (!relaxSubject && sc >= maxPerSubject) continue;
      picked.push(c);
      topicCount.set(c.topicId, tc + 1);
      subjectCount.set(c.subjectId, sc + 1);
    }
  };

  tryPick(false, false);
  if (picked.length < size) tryPick(true, false); // relax topic cap if pool is thin
  if (picked.length < size) tryPick(true, true); // last resort: relax subject cap too
  return picked.slice(0, size);
}

/**
 * Intro assessment: spread across all subjects, mixed difficulty, no history.
 */
export async function selectIntroQuestions(
  size = RATING.INTRO_SIZE,
): Promise<SelectedQuestion[]> {
  const subjects = await prisma.subject.findMany({ select: { id: true } });
  if (subjects.length === 0) return [];

  const perSubject = Math.max(1, Math.ceil(size / subjects.length));
  const picked: SelectedQuestion[] = [];

  for (const s of subjects) {
    const qs = await prisma.question.findMany({
      where: { subjectId: s.id, status: "APPROVED" },
      select: { id: true, subjectId: true, topicId: true, difficulty: true },
      orderBy: { difficulty: "asc" },
      take: 40,
    });
    // pick spread of difficulties
    const step = Math.max(1, Math.floor(qs.length / perSubject));
    for (let i = 0; i < qs.length && picked.length < size; i += step) {
      picked.push(qs[i]);
    }
  }
  return picked.slice(0, size);
}
