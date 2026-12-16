/**
 * Calendar days for streaks, the daily check-in and "in one day" badges (X-10).
 * Every such rule counts days in this one time zone, the platform's, so a day never
 * depends on the server's own zone or mixes UTC with local time.
 */
export const LEARNING_TIME_ZONE = 'Africa/Addis_Ababa';

const DAY_MS = 86_400_000;

function zonedParts(date: Date, timeZone: string) {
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
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
    second: get('second'),
  };
}

/** Whole days since 1970-01-01 of the calendar day `date` falls on in the zone. */
export function learningDayNumber(
  date: Date,
  timeZone: string = LEARNING_TIME_ZONE,
): number {
  const p = zonedParts(date, timeZone);
  return Math.floor(Date.UTC(p.year, p.month - 1, p.day) / DAY_MS);
}

/** The instant the zone's calendar day containing `date` began. */
export function startOfLearningDay(
  date: Date,
  timeZone: string = LEARNING_TIME_ZONE,
): Date {
  const p = zonedParts(date, timeZone);
  const wallAsUtc = Date.UTC(
    p.year,
    p.month - 1,
    p.day,
    p.hour,
    p.minute,
    p.second,
  );
  const offset = wallAsUtc - Math.floor(date.getTime() / 1000) * 1000;
  return new Date(Date.UTC(p.year, p.month - 1, p.day) - offset);
}

/**
 * How an activity at `now` changes the streak, given the last active instant: same day keeps
 * it, the next day adds one (with a bonus at 7 and 30 days), a gap starts again at 1.
 */
export function nextStreak(
  current: number,
  lastActive: Date | null | undefined,
  now: Date,
  timeZone: string = LEARNING_TIME_ZONE,
): { streak: number; bonus: boolean } {
  if (!lastActive) return { streak: 1, bonus: false };
  const diff =
    learningDayNumber(now, timeZone) - learningDayNumber(lastActive, timeZone);
  if (diff <= 0) return { streak: Math.max(current, 1), bonus: false };
  if (diff === 1) {
    const streak = current + 1;
    return { streak, bonus: streak === 7 || streak === 30 };
  }
  return { streak: 1, bonus: false };
}

/** Lessons needed in one learning day for the speed_learner badge. */
export const SPEED_LEARNER_LESSONS_PER_DAY = 3;

/** The streak as it stands now: kept through today and yesterday, 0 once a whole day was missed. */
export function liveStreak(
  current: number,
  lastActive: Date | null | undefined,
  now: Date = new Date(),
  timeZone: string = LEARNING_TIME_ZONE,
): number {
  if (!lastActive) return 0;
  const diff =
    learningDayNumber(now, timeZone) - learningDayNumber(lastActive, timeZone);
  return diff <= 1 ? current : 0;
}
