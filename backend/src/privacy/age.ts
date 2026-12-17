/**
 * Age arithmetic on calendar dates (YYYY-MM-DD), in the learner's own calendar day, so the
 * answer does not depend on the server's time zone. A birthday on 29 February counts as
 * reached on 1 March in years without one, the common legal reading.
 */
export interface CalendarDate {
  year: number;
  month: number; // 1-12
  day: number;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseIsoDate(value: unknown): CalendarDate | null {
  if (typeof value !== 'string') return null;
  const m = ISO_DATE.exec(value.trim());
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function fromDate(d: Date): CalendarDate {
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

/** Today in the given IANA zone (default Addis Ababa, where the platform is based). */
export function todayIn(
  timeZone = 'Africa/Addis_Ababa',
  now = new Date(),
): CalendarDate {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { year: get('year'), month: get('month'), day: get('day') };
}

export function ageOn(birth: CalendarDate, on: CalendarDate): number {
  let age = on.year - birth.year;
  const birthdayPassed =
    on.month > birth.month || (on.month === birth.month && on.day >= birth.day);
  // 29 February in a non-leap year: the birthday is reached on 1 March
  if (!birthdayPassed) age -= 1;
  return age;
}

export type AgeBand = 'too_young' | 'minor' | 'adult';

export function classifyAge(
  birth: CalendarDate,
  today: CalendarDate,
  limits: { minAge: number; consentAge: number },
): AgeBand {
  const age = ageOn(birth, today);
  if (age < limits.minAge) return 'too_young';
  if (age < limits.consentAge) return 'minor';
  return 'adult';
}

/** A birth date is plausible when it is in the past and less than 120 years ago. */
export function isPlausibleBirthDate(
  birth: CalendarDate,
  today: CalendarDate,
): boolean {
  const age = ageOn(birth, today);
  const notFuture =
    birth.year < today.year ||
    (birth.year === today.year &&
      (birth.month < today.month ||
        (birth.month === today.month && birth.day <= today.day)));
  return notFuture && age >= 0 && age < 120;
}

export function toIso(d: CalendarDate): string {
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${pad(d.year, 4)}-${pad(d.month)}-${pad(d.day)}`;
}

/** The UTC midnight Date that Prisma stores in a DATE column. */
export function toDbDate(d: CalendarDate): Date {
  return new Date(Date.UTC(d.year, d.month - 1, d.day));
}
