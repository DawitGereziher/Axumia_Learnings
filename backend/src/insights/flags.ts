import { createHash } from 'crypto';

export interface Variant {
  key: string;
  weight: number;
}

export interface FlagRow {
  key: string;
  enabled: boolean;
  rollout_pct: number;
  audience: string;
  variants: unknown;
}

export interface Person {
  id: string;
  role: string;
  minor: boolean;
}

export const AUDIENCES = ['all', 'students', 'instructors', 'adults'] as const;
export const METRICS = [
  'lesson_completed',
  'course_enrolled',
  'practice_answered',
  'mock_exam_finished',
] as const;
export type Metric = (typeof METRICS)[number];

/** A stable number from 0 to 9999 for this person and this key. */
export function bucket(key: string, userId: string, salt = ''): number {
  const h = createHash('sha256').update(`${key}:${salt}:${userId}`).digest();
  return h.readUInt32BE(0) % 10_000;
}

export function parseVariants(raw: unknown): Variant[] | null {
  if (!Array.isArray(raw)) return null;
  const out: Variant[] = [];
  for (const v of raw as unknown[]) {
    const o = v as { key?: unknown; weight?: unknown };
    if (typeof o?.key !== 'string' || !/^[a-z0-9_-]{1,40}$/.test(o.key)) {
      return null;
    }
    if (typeof o.weight !== 'number' || o.weight <= 0) return null;
    out.push({ key: o.key, weight: o.weight });
  }
  if (out.length < 2 || out[0].key !== 'control') return null;
  if (new Set(out.map((v) => v.key)).size !== out.length) return null;
  return out;
}

function inAudience(audience: string, p: Person): boolean {
  if (audience === 'students') return p.role === 'student';
  if (audience === 'instructors') return p.role === 'instructor';
  if (audience === 'adults') return !p.minor;
  return true;
}

/** True when the person takes part in a running experiment (and so is counted in its results). */
export function participates(flag: FlagRow, p: Person): boolean {
  return (
    !!parseVariants(flag.variants) &&
    flag.enabled &&
    !p.minor &&
    inAudience(flag.audience, p) &&
    bucket(flag.key, p.id) < flag.rollout_pct * 100
  );
}

/**
 * What a person gets from a flag: false (off), true (a plain feature on), or a variant key.
 * Learners under 18 never take part in experiments; they always see the control version.
 */
export function evaluate(flag: FlagRow, p: Person): boolean | string {
  const variants = parseVariants(flag.variants);
  if (!flag.enabled || !inAudience(flag.audience, p)) {
    return variants ? 'control' : false;
  }
  if (variants && p.minor) return 'control';
  const inRollout = bucket(flag.key, p.id) < flag.rollout_pct * 100;
  if (!variants) return inRollout;
  if (!inRollout) return 'control';
  const total = variants.reduce((n, v) => n + v.weight, 0);
  let pick = (bucket(flag.key, p.id, 'variant') / 10_000) * total;
  for (const v of variants) {
    if (pick < v.weight) return v.key;
    pick -= v.weight;
  }
  return variants[variants.length - 1].key;
}

/** Two-sided p-value of the difference between two shares (normal approximation). */
export function twoProportionP(
  a: { n: number; x: number },
  b: { n: number; x: number },
): number | null {
  if (a.n < 1 || b.n < 1) return null;
  const pa = a.x / a.n;
  const pb = b.x / b.n;
  const pool = (a.x + b.x) / (a.n + b.n);
  const se = Math.sqrt(pool * (1 - pool) * (1 / a.n + 1 / b.n));
  if (se === 0) return 1;
  const z = Math.abs(pa - pb) / se;
  return 2 * (1 - normalCdf(z));
}

function normalCdf(z: number): number {
  // Abramowitz and Stegun 26.2.17
  const t = 1 / (1 + 0.2316419 * z);
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p =
    d *
    t *
    (0.3193815 +
      t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return 1 - p;
}

/** The day in Addis Ababa (UTC+3, no daylight saving) that a moment falls on, as YYYY-MM-DD. */
export function addisDay(at: Date): string {
  return new Date(at.getTime() + 3 * 3_600_000).toISOString().slice(0, 10);
}

/** The UTC moments that start and end an Addis Ababa day. */
export function addisDayRange(day: string): { from: Date; to: Date } {
  const from = new Date(`${day}T00:00:00+03:00`);
  return { from, to: new Date(from.getTime() + 86_400_000) };
}
