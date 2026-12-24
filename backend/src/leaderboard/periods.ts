import { LEARNING_TIME_ZONE } from '../gamification/learning-day';

/** The time windows a board can cover (docs/LEADERBOARD.md, 3.1). */
export const PERIODS = ['week', 'month', 'quarter', 'all'] as const;
export type Period = (typeof PERIODS)[number];

const DAY_MS = 86_400_000;

export interface PeriodBounds {
  period: Period;
  /** Start of the window; null for all time */
  from: Date | null;
  /** End of the window (the moment the board was computed) */
  to: Date;
  /** When the window starts again; null for all time */
  resets_at: Date | null;
}

function zonedDate(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { year: get('year'), month: get('month'), day: get('day') };
}

/** Offset of the zone from UTC at `date`, in milliseconds. */
function zoneOffset(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  const wall = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return wall - Math.floor(date.getTime() / 1000) * 1000;
}

/** The instant the zone's calendar day `y-m-d` begins. */
export function startOfZoneDay(
  year: number,
  month: number,
  day: number,
  timeZone: string = LEARNING_TIME_ZONE,
): Date {
  const midnightUtc = Date.UTC(year, month - 1, day);
  // The offset at midday of that day, so a day that starts at a clock change still lands right
  const offset = zoneOffset(new Date(midnightUtc + DAY_MS / 2), timeZone);
  return new Date(midnightUtc - offset);
}

/**
 * Calendar windows in the platform's time zone: weeks start on Monday, months and quarters on
 * their first day. They reset, so every learner gets a fresh start.
 */
export function periodBounds(
  period: Period,
  now: Date = new Date(),
  timeZone: string = LEARNING_TIME_ZONE,
): PeriodBounds {
  if (period === 'all') return { period, from: null, to: now, resets_at: null };
  const { year, month, day } = zonedDate(now, timeZone);
  if (period === 'week') {
    const dayNumber = Math.floor(Date.UTC(year, month - 1, day) / DAY_MS);
    // 1970-01-01 was a Thursday, so (n + 3) % 7 is 0 on Mondays
    const monday = new Date((dayNumber - ((dayNumber + 3) % 7)) * DAY_MS);
    const nextMonday = new Date(monday.getTime() + 7 * DAY_MS);
    return {
      period,
      from: startOfZoneDay(
        monday.getUTCFullYear(),
        monday.getUTCMonth() + 1,
        monday.getUTCDate(),
        timeZone,
      ),
      to: now,
      resets_at: startOfZoneDay(
        nextMonday.getUTCFullYear(),
        nextMonday.getUTCMonth() + 1,
        nextMonday.getUTCDate(),
        timeZone,
      ),
    };
  }
  const span = period === 'month' ? 1 : 3;
  const firstMonth = Math.floor((month - 1) / span) * span + 1;
  const next = new Date(Date.UTC(year, firstMonth - 1 + span, 1));
  return {
    period,
    from: startOfZoneDay(year, firstMonth, 1, timeZone),
    to: now,
    resets_at: startOfZoneDay(
      next.getUTCFullYear(),
      next.getUTCMonth() + 1,
      1,
      timeZone,
    ),
  };
}

export function parsePeriod(value: unknown, fallback: Period): Period {
  return typeof value === 'string' &&
    (PERIODS as readonly string[]).includes(value)
    ? (value as Period)
    : fallback;
}
