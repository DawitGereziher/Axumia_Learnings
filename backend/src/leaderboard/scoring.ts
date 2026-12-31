/**
 * The pure rules behind both boards (docs/LEADERBOARD.md). Kept apart from the database so they
 * can be read, tuned and tested on their own.
 */

// ─── Instructor teaching points ──────────────────────────────────────────────

/** Points per event in an instructor's courses or sessions, and the rating prior. */
export const INSTRUCTOR_POINTS = {
  lesson_completed: 2,
  quiz_first_pass: 5,
  course_completed: 25,
  session_delivered: 15,
  question_answered: 3,
  flagged_session: -10,
  /** Reviews the platform average counts as, in the Bayesian rating */
  rating_prior_weight: 5,
  /** Platform average used before there are any reviews */
  rating_default_mean: 4,
  /** The quality factor runs from this (1 star) to 1.0 (5 stars) */
  min_quality_factor: 0.6,
} as const;

/** Session flags from session monitoring that mean the session wasn't properly delivered. */
export const PENALISED_SESSION_FLAGS = ['no_start', 'early_end'] as const;

/**
 * Average rating pulled toward the platform mean by `priorWeight` imaginary reviews, so a single
 * five-star review can't beat a long record of good ones.
 */
export function bayesianRating(
  ratingSum: number,
  ratingCount: number,
  platformMean: number,
  priorWeight: number = INSTRUCTOR_POINTS.rating_prior_weight,
): number {
  const mean =
    Number.isFinite(platformMean) && platformMean > 0
      ? platformMean
      : INSTRUCTOR_POINTS.rating_default_mean;
  return (mean * priorWeight + ratingSum) / (priorWeight + ratingCount);
}

/** From min_quality_factor at a 1-star rating to 1.0 at 5 stars, linear in between. */
export function qualityFactor(rating: number): number {
  const min = INSTRUCTOR_POINTS.min_quality_factor;
  const clamped = Math.min(5, Math.max(1, rating));
  return min + ((1 - min) * (clamped - 1)) / 4;
}

export interface InstructorTotals {
  /** Learner points after the per-learner cap */
  learner_points: number;
  questions_answered: number;
  flagged_sessions: number;
  rating_sum: number;
  rating_count: number;
}

export interface InstructorScore {
  score: number;
  base_points: number;
  answer_points: number;
  penalty_points: number;
  rating: number;
  quality_factor: number;
}

export function instructorScore(
  t: InstructorTotals,
  platformMean: number,
): InstructorScore {
  const answer_points =
    t.questions_answered * INSTRUCTOR_POINTS.question_answered;
  const penalty_points = t.flagged_sessions * INSTRUCTOR_POINTS.flagged_session;
  const rating = bayesianRating(t.rating_sum, t.rating_count, platformMean);
  const factor = qualityFactor(rating);
  const raw = Math.max(0, t.learner_points + answer_points + penalty_points);
  return {
    score: Math.round(raw * factor),
    base_points: t.learner_points,
    answer_points,
    penalty_points,
    rating: Math.round(rating * 100) / 100,
    quality_factor: Math.round(factor * 1000) / 1000,
  };
}

// ─── Ranking ─────────────────────────────────────────────────────────────────

/**
 * Standard competition ranking (1, 2, 2, 4): equal scores share a rank. The input must already be
 * in display order (score descending, then the tie-breaker).
 */
export function competitionRanks<T extends { score: number }>(
  rows: T[],
): (T & { rank: number })[] {
  let rank = 0;
  let previous: number | null = null;
  return rows.map((row, i) => {
    if (previous === null || row.score !== previous) rank = i + 1;
    previous = row.score;
    return { ...row, rank };
  });
}

/** Where a score would stand among ranked rows: 1 + the number of higher scores. */
export function rankAmong(score: number, ranked: { score: number }[]): number {
  return 1 + ranked.filter((r) => r.score > score).length;
}

/** Points needed to move above the nearest higher score, or null at the top. */
export function pointsToNextRank(
  score: number,
  ranked: { score: number }[],
): number | null {
  let nearest: number | null = null;
  for (const r of ranked) {
    if (r.score > score && (nearest === null || r.score < nearest)) {
      nearest = r.score;
    }
  }
  return nearest === null ? null : nearest - score + 1;
}

/** Share of ranked people at or below this score, 0 to 100. */
export function percentileAtOrBelow(
  score: number,
  ranked: { score: number }[],
): number {
  if (ranked.length === 0) return 100;
  const atOrBelow = ranked.filter((r) => r.score <= score).length;
  return Math.round((atOrBelow / ranked.length) * 100);
}

// ─── Privacy ─────────────────────────────────────────────────────────────────

export const LEARNER_VISIBILITIES = ['public', 'anonymous', 'hidden'] as const;
export type LearnerVisibility = (typeof LEARNER_VISIBILITIES)[number];

const MINOR_STATUSES = ['minor_pending', 'minor_consented', 'minor_refused'];

export function isMinor(ageStatus: string | null | undefined): boolean {
  return !!ageStatus && MINOR_STATUSES.includes(ageStatus);
}

/** Minors are never shown by name or photo: their "public" counts as "anonymous". */
export function effectiveVisibility(
  chosen: string | null | undefined,
  ageStatus: string | null | undefined,
): LearnerVisibility {
  const v: LearnerVisibility = (
    LEARNER_VISIBILITIES as readonly string[]
  ).includes(chosen ?? '')
    ? (chosen as LearnerVisibility)
    : 'public';
  if (v === 'public' && isMinor(ageStatus)) return 'anonymous';
  return v;
}

/** "Abebe K.": a public display name that does not give the full surname. */
export function learnerDisplayName(
  first?: string | null,
  last?: string | null,
): string {
  const f = (first ?? '').trim();
  const l = (last ?? '').trim();
  if (!f && !l) return 'Learner';
  if (!f) return `${l.charAt(0).toUpperCase()}.`;
  return l ? `${f} ${l.charAt(0).toUpperCase()}.` : f;
}

/** Instructors are public professionals: full name, as on their profile page. */
export function instructorDisplayName(
  first?: string | null,
  last?: string | null,
): string {
  const name = [first, last]
    .map((s) => (s ?? '').trim())
    .filter(Boolean)
    .join(' ');
  return name || 'Instructor';
}
