/**
 * Pure rules for phase D (docs/REACH.md): Telegram mini-app sign-in data, phone numbers, codes,
 * reminder hours and the data a lesson costs. Kept free of Nest so they can be tested alone.
 */
import { createHash, createHmac, randomInt, timingSafeEqual } from 'crypto';

export const REACH_TIME_ZONE = 'Africa/Addis_Ababa';

/** Hour of the day (0–23) in Addis Ababa. */
export function localHour(now: Date, timeZone = REACH_TIME_ZONE): number {
  const h = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).format(now);
  return Number(h) % 24;
}

/** Start of today in Addis Ababa, as an instant (UTC+3, no daylight saving). */
export function startOfLocalDay(now: Date): Date {
  const local = new Date(now.getTime() + 3 * 3_600_000);
  local.setUTCHours(0, 0, 0, 0);
  return new Date(local.getTime() - 3 * 3_600_000);
}

/**
 * An Ethiopian mobile number in E.164 form (+2519… or +2517…), or null. Accepts 09…, 07…,
 * 2519…, +251 9… with spaces or dashes.
 */
export function normaliseEthiopianMobile(input: string): string | null {
  const digits = input.replace(/[\s\-().]/g, '');
  const m = /^(?:\+?251|0)?([79]\d{8})$/.exec(digits);
  return m ? `+251${m[1]}` : null;
}

export function maskPhone(e164: string): string {
  return e164.length > 6 ? `${e164.slice(0, 5)}••••${e164.slice(-2)}` : '••••';
}

export function sixDigitCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

/** Codes are stored only as a keyed hash, so a database copy can't be used to link or verify. */
export function hashCode(code: string, pepper: string): string {
  return createHash('sha256').update(`${pepper}:${code}`).digest('hex');
}

export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

export interface TelegramWebAppUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

/**
 * Checks the launch data Telegram gives a mini app (Telegram's "Validating data received via the
 * Mini App"): an HMAC-SHA-256 of the sorted fields, keyed by HMAC("WebAppData", bot token).
 * Returns the Telegram user, or null when the data is forged, incomplete or older than maxAgeS.
 */
export function verifyWebAppInitData(
  initData: string,
  botToken: string,
  now = Date.now(),
  maxAgeS = 24 * 3600,
): TelegramWebAppUser | null {
  if (!initData || !botToken) return null;
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(initData);
  } catch {
    return null;
  }
  const hash = params.get('hash');
  if (!hash || !/^[0-9a-f]{64}$/.test(hash)) return null;
  const pairs: string[] = [];
  for (const [k, v] of params.entries()) {
    if (k === 'hash') continue;
    pairs.push(`${k}=${v}`);
  }
  pairs.sort();
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = createHmac('sha256', secret)
    .update(pairs.join('\n'))
    .digest('hex');
  if (!sameHash(expected, hash)) return null;
  const authDate = Number(params.get('auth_date'));
  if (
    !Number.isFinite(authDate) ||
    now / 1000 - authDate > maxAgeS ||
    authDate - now / 1000 > 300
  ) {
    return null;
  }
  try {
    const user = JSON.parse(
      params.get('user') ?? 'null',
    ) as TelegramWebAppUser | null;
    return user && Number.isSafeInteger(user.id) ? user : null;
  } catch {
    return null;
  }
}

/** Megabytes a lesson costs at a bitrate (kbit/s), for the data-saver estimate. */
export function megabytes(durationS: number, kbps: number): number {
  return Math.round(((durationS * kbps) / 8 / 1024) * 10) / 10;
}

/** Letters used for options in SMS and Telegram questions. */
export const OPTION_LETTERS = [
  'A',
  'B',
  'C',
  'D',
  'E',
  'F',
  'G',
  'H',
  'I',
  'J',
];

/** "A", "b", "2" or "B." as an option index, or null. */
export function optionFromReply(
  text: string,
  optionCount: number,
): number | null {
  const t = text
    .trim()
    .replace(/[.)\s]+$/, '')
    .toUpperCase();
  const letter = OPTION_LETTERS.indexOf(t);
  if (letter >= 0 && letter < optionCount) return letter;
  if (/^\d{1,2}$/.test(t)) {
    const n = Number(t) - 1;
    if (n >= 0 && n < optionCount) return n;
  }
  return null;
}

/** A question as plain text for SMS or Telegram: the stem and lettered options. */
export function questionText(
  stem: string,
  options: string[],
  type: string,
): string {
  if (type === 'text') return stem;
  const opts = (type === 'true_false' ? ['True', 'False'] : options)
    .map((o, i) => `${OPTION_LETTERS[i]}) ${o}`)
    .join('\n');
  return `${stem}\n${opts}`;
}
