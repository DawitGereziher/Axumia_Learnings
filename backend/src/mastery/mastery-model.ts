/**
 * The learner model (phase A, docs/MASTERY.md). Pure functions, so every rule can be tested
 * without a database and explained to a teacher.
 *
 * Two numbers are kept per learner and skill:
 *  - p_known: Bayesian knowledge tracing (Corbett and Anderson, 1994). Each answer moves the
 *    probability that the learner knows the skill, allowing for lucky guesses and slips.
 *  - half_life_h: how long recall lasts. Recall after t hours is 2^(-t / half_life). A correct
 *    answer after a gap makes the half-life longer; a wrong one makes it shorter. A skill is due
 *    for review when its recall falls below REVIEW_RECALL.
 */

export interface BktParams {
  /** Chance of knowing the skill before any evidence */
  pInit: number;
  /** Chance of learning it from one practice opportunity */
  pLearn: number;
  /** Chance of a wrong answer although the skill is known */
  pSlip: number;
}

export const DEFAULT_BKT: BktParams = { pInit: 0.2, pLearn: 0.15, pSlip: 0.1 };

/** A placement test measures and does not teach, so learning is off there; with no evidence yet
 * it starts undecided (0.5), so two right answers are enough to skip a skill. */
export const PLACEMENT_BKT: BktParams = {
  ...DEFAULT_BKT,
  pInit: 0.5,
  pLearn: 0,
};

/** p_known at or above this, after at least MIN_ATTEMPTS answers, counts as mastered. */
export const MASTERY_THRESHOLD = 0.95;
export const MIN_ATTEMPTS = 3;
/** A placement answer set this high is enough to skip the skill's lessons. */
export const SKIP_THRESHOLD = 0.85;
/** Review when expected recall falls below this. */
export const REVIEW_RECALL = 0.7;

export const MIN_HALF_LIFE_H = 12;
export const MAX_HALF_LIFE_H = 24 * 180;
export const START_HALF_LIFE_H = 24;

/** Chance of a right answer by guessing, from the question type. */
export function guessChance(type: string, optionCount: number): number {
  switch (type) {
    case 'true_false':
      return 0.5;
    case 'multiple_choice':
      return optionCount >= 2 ? Math.min(0.5, 1 / optionCount) : 0.25;
    case 'multiple_select':
      return 0.1;
    default:
      return 0.05; // typed answers are hard to guess
  }
}

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));

/** One BKT step: the evidence of this answer, then the chance of learning from it. */
export function updateKnown(
  prior: number,
  correct: boolean,
  guess: number,
  params: BktParams = DEFAULT_BKT,
): number {
  const p = clamp(prior, 0.001, 0.999);
  const slip = params.pSlip;
  const posterior = correct
    ? (p * (1 - slip)) / (p * (1 - slip) + (1 - p) * guess)
    : (p * slip) / (p * slip + (1 - p) * (1 - guess));
  return clamp(posterior + (1 - posterior) * params.pLearn, 0.001, 0.999);
}

/** Expected recall now, from the time since the skill was last practised. */
export function recall(
  lastSeen: Date | null,
  halfLifeH: number,
  now: Date,
): number {
  if (!lastSeen) return 0;
  const hours = Math.max(0, (now.getTime() - lastSeen.getTime()) / 3_600_000);
  return Math.pow(2, -hours / Math.max(1, halfLifeH));
}

/**
 * New half-life after an answer. A correct answer grows it more when it came after a longer gap
 * (the "spacing effect") and when the skill is well known; a wrong answer shrinks it.
 */
export function nextHalfLife(
  halfLifeH: number,
  correct: boolean,
  recallBefore: number,
  pKnown: number,
): number {
  if (!correct) return clamp(halfLifeH * 0.4, MIN_HALF_LIFE_H, MAX_HALF_LIFE_H);
  // Recall was low and the learner still got it right: strong evidence the memory lasts.
  const factor = 1.3 + (1 - recallBefore) * 1.2 + pKnown * 0.5;
  return clamp(halfLifeH * factor, MIN_HALF_LIFE_H, MAX_HALF_LIFE_H);
}

/** When recall will fall to REVIEW_RECALL. */
export function nextReviewAt(seenAt: Date, halfLifeH: number): Date {
  const hours = -halfLifeH * Math.log2(REVIEW_RECALL);
  return new Date(seenAt.getTime() + hours * 3_600_000);
}

export interface MasteryState {
  p_known: number;
  attempts: number;
  correct: number;
  last_seen_at: Date | null;
  half_life_h: number;
  next_review_at: Date | null;
  mastered_at: Date | null;
}

export function initialState(params: BktParams = DEFAULT_BKT): MasteryState {
  return {
    p_known: params.pInit,
    attempts: 0,
    correct: 0,
    last_seen_at: null,
    half_life_h: START_HALF_LIFE_H,
    next_review_at: null,
    mastered_at: null,
  };
}

/** Applies one answer. Answers are applied in the order they happened on the device. */
export function applyAnswer(
  state: MasteryState,
  answer: { correct: boolean; guess: number; at: Date },
  params: BktParams = DEFAULT_BKT,
): MasteryState {
  const before = recall(state.last_seen_at, state.half_life_h, answer.at);
  const pKnown = updateKnown(
    state.p_known,
    answer.correct,
    answer.guess,
    params,
  );
  // An answer seen again within the same hour says little about memory, so the half-life only
  // moves on spaced answers (or on the first one).
  const spaced =
    !state.last_seen_at ||
    answer.at.getTime() - state.last_seen_at.getTime() >= 3_600_000;
  const halfLife = spaced
    ? nextHalfLife(state.half_life_h, answer.correct, before, pKnown)
    : answer.correct
      ? state.half_life_h
      : Math.max(MIN_HALF_LIFE_H, state.half_life_h * 0.7);
  const attempts = state.attempts + 1;
  const correct = state.correct + (answer.correct ? 1 : 0);
  // Answers that arrive late from an offline queue never move "last seen" backwards.
  const lastSeen =
    state.last_seen_at && state.last_seen_at > answer.at
      ? state.last_seen_at
      : answer.at;
  let masteredAt = state.mastered_at;
  if (!masteredAt && pKnown >= MASTERY_THRESHOLD && attempts >= MIN_ATTEMPTS) {
    masteredAt = answer.at;
  } else if (masteredAt && pKnown < 0.6) {
    masteredAt = null; // clearly forgotten: it has to be won back
  }
  return {
    p_known: pKnown,
    attempts,
    correct,
    last_seen_at: lastSeen,
    half_life_h: halfLife,
    next_review_at: nextReviewAt(lastSeen, halfLife),
    mastered_at: masteredAt,
  };
}

export type SkillStatus = 'new' | 'learning' | 'mastered' | 'fading';

/** What a learner sees for a skill. */
export function skillStatus(
  state: Pick<
    MasteryState,
    'attempts' | 'mastered_at' | 'last_seen_at' | 'half_life_h'
  >,
  now: Date,
): SkillStatus {
  if (state.attempts === 0) return 'new';
  const r = recall(state.last_seen_at, state.half_life_h, now);
  if (state.mastered_at) return r < REVIEW_RECALL ? 'fading' : 'mastered';
  return 'learning';
}

/** Learner ability on the difficulty scale, from p_known (logit). */
export function ability(pKnown: number): number {
  const p = clamp(pKnown, 0.02, 0.98);
  // Centred so p 0.5 → 0 and a mastered skill (0.95) sits near +2
  return Math.log(p / (1 - p)) * 0.7;
}

/**
 * Chooses the question whose difficulty is closest to the learner's ability, skipping ones seen
 * recently. Ties keep the given order, so callers can shuffle first.
 */
export function pickByDifficulty<T extends { id: string; difficulty: number }>(
  candidates: T[],
  target: number,
  avoid: ReadonlySet<string>,
): T | null {
  let best: T | null = null;
  let bestGap = Infinity;
  for (const c of candidates) {
    const gap = Math.abs(c.difficulty - target) + (avoid.has(c.id) ? 10 : 0);
    if (gap < bestGap) {
      best = c;
      bestGap = gap;
    }
  }
  return best;
}

export interface SkillChoice {
  skill_id: string;
  p_known: number;
  attempts: number;
  recall: number;
}

/**
 * Orders skills for a daily review: due skills first (lowest recall), then the weakest of the
 * rest the learner has started. New, never-practised skills are left to lessons and placement.
 */
export function reviewOrder(skills: SkillChoice[]): SkillChoice[] {
  const started = skills.filter((s) => s.attempts > 0);
  const due = started
    .filter((s) => s.recall < REVIEW_RECALL)
    .sort((a, b) => a.recall - b.recall);
  const rest = started
    .filter((s) => s.recall >= REVIEW_RECALL && s.p_known < MASTERY_THRESHOLD)
    .sort((a, b) => a.p_known - b.p_known);
  return [...due, ...rest];
}

/**
 * Orders skills for adaptive practice: mostly the "zone" just above what the learner knows
 * (started, not mastered), with fading mastered skills mixed in and untouched skills last.
 */
export function adaptiveOrder(skills: SkillChoice[]): SkillChoice[] {
  const zone = skills
    .filter((s) => s.attempts > 0 && s.p_known < MASTERY_THRESHOLD)
    .sort((a, b) => a.p_known - b.p_known);
  const fading = skills
    .filter((s) => s.p_known >= MASTERY_THRESHOLD && s.recall < REVIEW_RECALL)
    .sort((a, b) => a.recall - b.recall);
  const fresh = skills.filter((s) => s.attempts === 0);
  const out: SkillChoice[] = [];
  // Two zone skills for every fading one, then new skills
  while (zone.length || fading.length) {
    if (zone.length) out.push(zone.shift()!);
    if (zone.length) out.push(zone.shift()!);
    if (fading.length) out.push(fading.shift()!);
  }
  return [...out, ...fresh];
}

/**
 * Placement picks the skill we are least sure about (p closest to 0.5), asked at most twice.
 */
export function placementNext(
  skills: { skill_id: string; p_known: number; asked: number }[],
): string | null {
  let best: string | null = null;
  let bestScore = Infinity;
  for (const s of skills) {
    if (s.asked >= 2) continue;
    // Prefer unasked skills, then the most uncertain
    const score = Math.abs(s.p_known - 0.5) + s.asked * 0.6;
    if (score < bestScore) {
      best = s.skill_id;
      bestScore = score;
    }
  }
  return best;
}
