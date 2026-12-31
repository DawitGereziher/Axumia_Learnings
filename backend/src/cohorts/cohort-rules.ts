/**
 * Cohort rules (phase E, docs/COHORTS.md). Pure functions, tested on their own.
 */
import { randomInt } from 'crypto';
import { redactPii } from '../tutor/guardrails';

// No 0/O or 1/I, so a code read aloud in class is typed right
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function joinCode(length = 8): string {
  let out = '';
  for (let i = 0; i < length; i++)
    out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out;
}

export function normaliseCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Members open the meeting link from 15 minutes before a class until it ends. */
export const CLASS_EARLY_MS = 15 * 60_000;

export function classWindow(startsAt: Date, durationMin: number) {
  return {
    opens: new Date(startsAt.getTime() - CLASS_EARLY_MS),
    ends: new Date(startsAt.getTime() + durationMin * 60_000),
  };
}

export function isJoinable(
  startsAt: Date,
  durationMin: number,
  now = new Date(),
) {
  const w = classWindow(startsAt, durationMin);
  return now >= w.opens && now <= w.ends;
}

const MEETING_LINK =
  /^https:\/\/(([a-z0-9-]+\.)*zoom\.us\/j\/\d+[^\s]*|meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}(\?[^\s]*)?|teams\.microsoft\.com\/l\/meetup-join\/[^\s]+)$/i;

export function isMeetingLink(url: string): boolean {
  return MEETING_LINK.test(url.trim());
}

/**
 * Splits members into study groups of about `size`. Learners under 18 are only grouped with
 * other learners under 18, so adults and children never share a private group.
 */
export function formGroups(
  members: { user_id: string; minor: boolean }[],
  size: number,
  rand: (n: number) => number = randomInt,
): string[][] {
  const s = Math.max(2, Math.min(12, Math.floor(size)));
  const split = (list: string[]): string[][] => {
    const shuffled = [...list];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = rand(i + 1);
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    if (shuffled.length === 0) return [];
    const count = Math.max(1, Math.round(shuffled.length / s));
    const groups: string[][] = Array.from({ length: count }, () => []);
    shuffled.forEach((id, i) => groups[i % count].push(id));
    return groups;
  };
  return [
    ...split(members.filter((m) => !m.minor).map((m) => m.user_id)),
    ...split(members.filter((m) => m.minor).map((m) => m.user_id)),
  ];
}

/**
 * The next piece of work for a reviewer: not their own, not one they already have, still
 * short of reviews, and the one with the fewest reviews so far (oldest first on a tie).
 */
export function pickForReview(
  subs: { id: string; user_id: string; reviews: number; submitted_at: Date }[],
  reviewerId: string,
  already: Set<string>,
  perSubmission: number,
): string | null {
  const open = subs
    .filter(
      (s) =>
        s.user_id !== reviewerId &&
        !already.has(s.id) &&
        s.reviews < perSubmission,
    )
    .sort(
      (a, b) =>
        a.reviews - b.reviews ||
        a.submitted_at.getTime() - b.submitted_at.getTime(),
    );
  return open[0]?.id ?? null;
}

export interface Criterion {
  criterion: string;
  max: number;
}

/** Checks a review's scores against the rubric; returns them cleaned or throws a message. */
export function checkScores(
  rubric: Criterion[],
  scores: Record<string, unknown>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of rubric) {
    const v = Number(scores[c.criterion]);
    if (!Number.isInteger(v) || v < 0 || v > c.max) {
      throw new Error(
        `Give “${c.criterion}” a whole number from 0 to ${c.max}`,
      );
    }
    out[c.criterion] = v;
  }
  return out;
}

const URL = /\b(?:https?:\/\/|www\.)\S+/gi;

/** Study group posts: plain text, no links, no phone numbers or emails. */
export function cleanPost(text: string): string {
  return redactPii(text.replace(URL, '[link removed]'))
    .replace(/\s+\n/g, '\n')
    .trim();
}

/** Week number (1-based) of a date within a cohort, or 0 before it starts. */
export function cohortWeek(startsOn: Date, now = new Date()): number {
  const days = Math.floor((now.getTime() - startsOn.getTime()) / 86_400_000);
  return days < 0 ? 0 : Math.floor(days / 7) + 1;
}
