/**
 * Quiz grading rules (phase 4, L-02). Pure functions so they can be tested without a database.
 *
 * Text answers follow the QTI "match against accepted responses" rule: the learner's answer
 * must equal one of the accepted answers after both are normalised. A substring is not enough.
 */
import { randomInt } from 'crypto';

export const QUESTION_TYPES = [
  'multiple_choice',
  'multiple_select',
  'true_false',
  'text',
] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const REVIEW_MODES = [
  'after_each_attempt',
  'after_passing',
  'after_last_attempt',
  'never',
] as const;
export type ReviewMode = (typeof REVIEW_MODES)[number];

export const ATTEMPT_STATUS = {
  IN_PROGRESS: 'in_progress',
  SUBMITTED: 'submitted',
  EXPIRED: 'expired',
} as const;

export const TRUE_FALSE_OPTIONS = ['True', 'False'];

/** What the server keeps about one question when an attempt starts. */
export interface AnswerKeyEntry {
  type: string;
  /**
   * Option index as a string for choice questions, sorted indexes joined by commas for
   * multiple_select ("0,2"), the main accepted answer for text.
   */
  correct: string;
  accepted: string[];
  points: number;
  explanation: string | null;
}

export type AnswerKey = Record<string, AnswerKeyEntry>;

/** questionId → original option indexes, in the order the learner sees them. */
export type OptionOrders = Record<string, number[]>;

/**
 * Unicode NFKC, case folded, trimmed, inner whitespace collapsed, and punctuation at either end
 * removed. "  Addis   Ababa. " and "addis ababa" are the same answer; "Addis Ababa city" is not.
 */
export function normaliseAnswer(value: string): string {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase('und')
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/^[\p{P}\p{S}\s]+|[\p{P}\p{S}\s]+$/gu, '');
}

export function textMatches(answer: string, accepted: string[]): boolean {
  const given = normaliseAnswer(answer);
  if (!given) return false;
  return accepted.some((a) => {
    const expected = normaliseAnswer(a);
    return expected.length > 0 && expected === given;
  });
}

/** "2, 0,2" → [0, 2]: distinct option indexes in order, or null when anything else is in it. */
export function parseSelection(value: string): number[] | null {
  const parts = value
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  if (!parts.length || parts.some((p) => !/^\d+$/.test(p))) return null;
  return [...new Set(parts.map(Number))].sort((a, b) => a - b);
}

/**
 * Grades one answer. For choice questions `answer` is the index the learner picked in the
 * order they saw; `order` maps it back to the original option index. A multiple_select
 * answer lists every picked index and is right only when it is exactly the right set (no
 * partial credit, so guessing every option never scores).
 */
export function isAnswerCorrect(
  key: AnswerKeyEntry,
  answer: string,
  order?: number[],
): boolean {
  if (key.type === 'text') {
    return textMatches(answer, [key.correct, ...key.accepted]);
  }
  if (key.type === 'multiple_select') {
    const picked = parseSelection(answer);
    const expected = parseSelection(key.correct);
    if (!picked || !expected) return false;
    const original = picked.map((i) => (order ? order[i] : i));
    if (original.some((i) => i === undefined)) return false;
    const got = [...new Set(original)].sort((a, b) => a - b);
    return (
      got.length === expected.length && got.every((v, i) => v === expected[i])
    );
  }
  const shown = /^\d+$/.test(answer.trim()) ? Number(answer.trim()) : NaN;
  if (!Number.isInteger(shown)) return false;
  const original = order ? order[shown] : shown;
  if (original === undefined) return false;
  return String(original) === key.correct.trim();
}

/** Converts an index the learner saw back to the original option index (for storage). */
export function originalOptionIndex(answer: string, order?: number[]): string {
  if (order && answer.includes(',')) {
    const picked = parseSelection(answer);
    if (!picked) return answer;
    const original = picked.map((i) => order[i]);
    if (original.some((i) => i === undefined)) return answer;
    return [...original].sort((a, b) => a - b).join(',');
  }
  if (!order || !/^\d+$/.test(answer.trim())) return answer;
  const original = order[Number(answer.trim())];
  return original === undefined ? answer : String(original);
}

/** Percentage rounded down, so a score never shows higher than earned. */
export function scorePercent(earned: number, total: number): number {
  if (total <= 0) return 0;
  return Math.floor((earned * 100) / total);
}

/** Exact pass rule: 69.5% does not pass a 70% quiz. A quiz with no points cannot be passed. */
export function hasPassed(
  earned: number,
  total: number,
  passScore: number,
): boolean {
  if (total <= 0) return false;
  return earned * 100 >= passScore * total;
}

/**
 * Whether a learner may see correct answers and explanations for an attempt.
 * `attemptsLeft` is null when attempts are unlimited.
 */
export function mayReviewAnswers(
  mode: string,
  passed: boolean,
  attemptsLeft: number | null,
): boolean {
  switch (mode) {
    case 'never':
      return false;
    case 'after_passing':
      return passed;
    case 'after_last_attempt':
      return passed || attemptsLeft === 0;
    default:
      return true;
  }
}

/** Fisher–Yates with a cryptographic source, so the order cannot be predicted. */
export function shuffled<T>(items: readonly T[], rand = randomInt): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export interface PlanQuestion {
  id: string;
  type: string;
  options: string[];
  correct: string;
  accepted_answers: string[];
  points: number;
  explanation: string | null;
  position: number;
}

export interface PlanSettings {
  questions_per_attempt: number | null;
  shuffle_questions: boolean;
  shuffle_options: boolean;
}

export interface AttemptPlan {
  questionIds: string[];
  optionOrders: OptionOrders;
  answerKey: AnswerKey;
}

/** Chooses the questions for one attempt, their order and the order of their options. */
export function planAttempt(
  questions: readonly PlanQuestion[],
  settings: PlanSettings,
  rand = randomInt,
): AttemptPlan {
  const byPosition = [...questions].sort(
    (a, b) => a.position - b.position || a.id.localeCompare(b.id),
  );
  const draw =
    settings.questions_per_attempt &&
    settings.questions_per_attempt < byPosition.length
      ? settings.questions_per_attempt
      : byPosition.length;

  let chosen: PlanQuestion[];
  if (draw < byPosition.length) {
    chosen = shuffled(byPosition, rand).slice(0, draw);
    if (!settings.shuffle_questions) {
      chosen.sort(
        (a, b) => a.position - b.position || a.id.localeCompare(b.id),
      );
    }
  } else {
    chosen = settings.shuffle_questions
      ? shuffled(byPosition, rand)
      : byPosition;
  }

  const optionOrders: OptionOrders = {};
  const answerKey: AnswerKey = {};
  for (const q of chosen) {
    if (
      settings.shuffle_options &&
      (q.type === 'multiple_choice' || q.type === 'multiple_select')
    ) {
      optionOrders[q.id] = shuffled(
        q.options.map((_, i) => i),
        rand,
      );
    }
    answerKey[q.id] = {
      type: q.type,
      correct: q.correct,
      accepted: q.accepted_answers ?? [],
      points: q.points,
      explanation: q.explanation ?? null,
    };
  }
  return { questionIds: chosen.map((q) => q.id), optionOrders, answerKey };
}

/** Options in the order the learner sees them for this attempt. */
export function displayedOptions(
  options: string[],
  order?: number[],
): string[] {
  if (!order) return options;
  return order.map((i) => options[i]);
}

/** Validates a question's answer key against its type; returns an error message or null. */
export function questionKeyError(q: {
  type: string;
  options: string[];
  correct: string;
  accepted_answers?: string[];
}): string | null {
  if (!(QUESTION_TYPES as readonly string[]).includes(q.type)) {
    return 'Unknown question type';
  }
  if (q.type === 'text') {
    const all = [q.correct, ...(q.accepted_answers ?? [])];
    return all.some((a) => normaliseAnswer(a).length > 0)
      ? null
      : 'A text question needs at least one accepted answer';
  }
  const options = q.type === 'true_false' ? TRUE_FALSE_OPTIONS : q.options;
  if (q.type === 'multiple_choice' || q.type === 'multiple_select') {
    if (options.length < 2)
      return 'A multiple-choice question needs at least two options';
    if (options.some((o) => !o || !o.trim())) return 'Options cannot be empty';
  }
  if (q.type === 'multiple_select') {
    const picked = parseSelection(q.correct);
    if (!picked) return 'Choose at least one right answer';
    if (picked.some((i) => i >= options.length)) {
      return 'Every right answer must be one of the options';
    }
    return null;
  }
  if (!/^\d+$/.test(q.correct.trim())) {
    return 'The correct answer must be the index of an option';
  }
  if (Number(q.correct) >= options.length) {
    return 'The correct answer must be one of the options';
  }
  return null;
}
