// All rating tunables in one place — "configurable" per spec.
export const RATING = {
  MIN: 0,
  START: 1000,
  ELITE: 5000,

  // Elo expectation scale (classic 400).
  SCALE: 400,

  // K-factor by calibration state.
  K_PROVISIONAL: 48, // first 5 quizzes move fast
  K_ESTABLISHED: 24,
  K_INTRO: 110, // intro assessment swings hard to place the user quickly

  // Calibration: status flips to ESTABLISHED after this many completed quizzes.
  CALIBRATION_QUIZZES: 5,

  // Non-linear high-end: positive gains are compressed above SOFT_CAP so that
  // reaching 4000+ requires sustained dominance. gainScale -> 0 as rating -> ELITE.
  SOFT_CAP: 2500,
  COMPRESSION: 1.7, // higher = harder to climb past the soft cap

  // Per-question difficulty band around the user's rating for adaptive quizzes.
  DIFFICULTY_BAND: 150,

  QUIZ_SIZE: 10,
  INTRO_SIZE: 12,

  // ----- Quiz builder tunables -----
  MIN_QUIZ_SIZE: 5,
  MAX_QUIZ_SIZE: 25,
  // Fraction of an ADAPTIVE quiz chosen by the knowledge graph; the rest is
  // purely random within the rating band (exploration).
  GRAPH_PORTION: 0.6,
  // HARD quizzes center their difficulty band this far above the user's rating.
  HARD_OFFSET: 400,
  // A topic with EMA accuracy below this is considered "weak".
  WEAK_TOPIC_THRESHOLD: 0.55,
} as const;

// How confident we are in the current rating (0..1). Grows over calibration.
export function confidenceFor(quizCount: number): number {
  return Math.min(1, quizCount / RATING.CALIBRATION_QUIZZES);
}
