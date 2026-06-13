// Spaced-repetition readiness for previously-incorrect questions.
// Correctly-answered questions are excluded entirely upstream; this only scores
// whether an incorrectly-answered question is "due" to reappear.

const DAY_MS = 24 * 60 * 60 * 1000;

export interface RepeatInput {
  difficulty: number;
  userRating: number;
  attempts: number; // how many times the user has answered it (all wrong)
  lastSeenAt: Date | null;
  now?: number;
}

/**
 * Returns a 0..1 readiness. Higher = more due to reappear.
 *  - time elapsed increases readiness (forgetting curve)
 *  - more prior attempts increases the base interval (harder to "graduate")
 *  - questions near the user's level resurface sooner than far-off ones
 */
export function repeatReadiness(i: RepeatInput): number {
  const now = i.now ?? Date.now();
  if (!i.lastSeenAt) return 1;

  const elapsedDays = (now - i.lastSeenAt.getTime()) / DAY_MS;

  // Base interval grows with attempts (Leitner-ish): 1, 2, 4, 8 ... days.
  const baseInterval = Math.pow(2, Math.max(0, i.attempts - 1));

  // Questions far from the user's level are less urgent.
  const gap = Math.abs(i.difficulty - i.userRating);
  const relevance = Math.exp(-gap / 600); // 1 at gap 0, decays out

  const readiness = (elapsedDays / baseInterval) * relevance;
  return Math.max(0, Math.min(1, readiness));
}
