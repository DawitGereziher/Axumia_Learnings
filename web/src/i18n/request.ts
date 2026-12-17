import { cookies, headers } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';
import {
  CALENDAR_COOKIE,
  FALLBACK_TIME_ZONE,
  LOCALE_COOKIE,
  LOCALE_HEADER,
  TIME_ZONE_COOKIE,
  defaultLocale,
  isCalendar,
  isLocale,
  isTimeZone,
  negotiateLocale,
  type CalendarId,
  type Locale,
} from './locales';
import { loadMessages } from './messages';
import { formatsFor } from './formats';

/**
 * The reader's language, in order: the address prefix (/am/...), the language cookie,
 * the browser's Accept-Language, then English (phase 6, N-03).
 */
export async function resolveLocale(): Promise<Locale> {
  const [h, c] = await Promise.all([headers(), cookies()]);
  const fromPath = h.get(LOCALE_HEADER);
  if (isLocale(fromPath)) return fromPath;
  const fromCookie = c.get(LOCALE_COOKIE)?.value;
  if (isLocale(fromCookie)) return fromCookie;
  return negotiateLocale(h.get('accept-language')) ?? defaultLocale;
}

export async function resolveCalendar(): Promise<CalendarId> {
  const value = (await cookies()).get(CALENDAR_COOKIE)?.value;
  return isCalendar(value) ? value : 'gregory';
}

export default getRequestConfig(async () => {
  const locale = await resolveLocale();
  const c = await cookies();
  const zone = c.get(TIME_ZONE_COOKIE)?.value;
  const timeZone = isTimeZone(zone) ? zone : FALLBACK_TIME_ZONE;
  const calendar = await resolveCalendar();
  return {
    locale,
    timeZone,
    messages: await loadMessages(locale),
    formats: formatsFor(calendar),
  };
});
