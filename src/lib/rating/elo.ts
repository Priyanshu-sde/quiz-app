import { clamp } from "@/lib/utils";
import { RATING, confidenceFor } from "./config";

export interface AnsweredQuestion {
  difficulty: number;
  isCorrect: boolean;
}

export interface RatingResult {
  oldRating: number;
  newRating: number;
  delta: number;
  confidence: number;
}

// Expected score that a player of `rating` beats a problem of `difficulty`.
function expected(rating: number, difficulty: number): number {
  return 1 / (1 + Math.pow(10, (difficulty - rating) / RATING.SCALE));
}

// Non-linear compression of positive gains above the soft cap.
// At/under SOFT_CAP -> 1. Approaching ELITE -> ~0. Negative deltas unaffected.
function gainScale(rating: number): number {
  if (rating <= RATING.SOFT_CAP) return 1;
  const headroom = RATING.ELITE - RATING.SOFT_CAP;
  const above = clamp(rating - RATING.SOFT_CAP, 0, headroom);
  const frac = above / headroom; // 0..1
  return Math.pow(1 - frac, RATING.COMPRESSION);
}

/**
 * Apply an Elo update across all questions in a quiz.
 *
 * Each question is an independent "match". A correct answer on a hard question
 * (difficulty >> rating) yields a large positive delta; an easy question yields
 * little. Wrong answers cut the rating, scaled the same way. The soft-cap
 * compression keeps the population concentrated in 1000–2500.
 */
export function applyQuizRating(args: {
  currentRating: number;
  quizCount: number;
  isIntro?: boolean;
  isProvisional: boolean;
  answers: AnsweredQuestion[];
}): RatingResult {
  const { currentRating, answers, isIntro, isProvisional, quizCount } = args;

  const k = isIntro
    ? RATING.K_INTRO
    : isProvisional
      ? RATING.K_PROVISIONAL
      : RATING.K_ESTABLISHED;

  // Per-question K so a 10-question quiz isn't 10x a single match.
  const perK = k / Math.max(1, answers.length);

  let rating = currentRating;
  for (const a of answers) {
    const score = a.isCorrect ? 1 : 0;
    const exp = expected(rating, a.difficulty);
    let delta = perK * (score - exp);
    if (delta > 0) delta *= gainScale(rating);
    rating += delta;
  }

  const newRating = Math.round(clamp(rating, RATING.MIN, RATING.ELITE));

  return {
    oldRating: currentRating,
    newRating,
    delta: newRating - currentRating,
    confidence: confidenceFor(quizCount + 1),
  };
}
