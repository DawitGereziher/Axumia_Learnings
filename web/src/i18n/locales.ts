/**
 * Interface languages (phase 6). Keep in step with backend/src/common/i18n/locales.ts
 * and mobile/lib/l10n. Order is the order of the language menu.
 */
export const locales = ['en', 'am', 'om', 'ti', 'ar', 'fr', 'es', 'de'] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = 'en';

/**
 * Languages whose translation is complete (platform checklist part 6). Only these get
 * hreflang links and sitemap entries; the others are marked "partly translated" in the
 * language menu, and the words they lack show in English. `npm run i18n:check` fails when
 * one of these is missing a message, except the admin console, which stays in English.
 * Add a language here once its catalogue is complete and a native speaker has reviewed it.
 */
export const completeLocales: readonly Locale[] = ['en', 'am'];

export function isComplete(locale: Locale): boolean {
  return completeLocales.includes(locale);
}

/** Languages written right to left. */
export const rtlLocales: readonly Locale[] = ['ar'];

/** Each language in its own name, so people can find theirs. */
export const localeNames: Record<Locale, string> = {
  en: 'English',
  am: 'አማርኛ',
  om: 'Afaan Oromoo',
  ti: 'ትግርኛ',
  ar: 'العربية',
  fr: 'Français',
  es: 'Español',
  de: 'Deutsch',
};

export const calendars = ['gregory', 'ethiopic'] as const;
export type CalendarId = (typeof calendars)[number];

/** Cookies the server reads to render in the reader's language, zone and calendar. */
export const LOCALE_COOKIE = 'NEXT_LOCALE';
export const TIME_ZONE_COOKIE = 'axumia_tz';
export const CALENDAR_COOKIE = 'axumia_cal';
/** Set by the proxy when the address starts with a language, e.g. /am/courses */
export const LOCALE_HEADER = 'x-axumia-locale';
/** The address without its language prefix, for hreflang links */
export const PATH_HEADER = 'x-axumia-path';
/** Zone used until the browser tells us its own */
export const FALLBACK_TIME_ZONE = 'Africa/Addis_Ababa';

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (locales as readonly string[]).includes(value);
}

export function isCalendar(value: unknown): value is CalendarId {
  return typeof value === 'string' && (calendars as readonly string[]).includes(value);
}

export function direction(locale: Locale): 'rtl' | 'ltr' {
  return rtlLocales.includes(locale) ? 'rtl' : 'ltr';
}

export function isTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 64 || !/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(value)) {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Splits "/am/courses" into ["am", "/courses"]; addresses without a language give [null, path]. */
export function splitLocalePrefix(pathname: string): [Locale | null, string] {
  const match = /^\/([a-z]{2})(?=\/|$)/.exec(pathname);
  if (match && isLocale(match[1])) {
    return [match[1], pathname.slice(3) || '/'];
  }
  return [null, pathname];
}

/** "/courses" in Amharic is "/am/courses"; English has no prefix. */
export function localisedPath(locale: Locale, path: string): string {
  if (locale === defaultLocale) return path;
  return path === '/' ? `/${locale}` : `/${locale}${path}`;
}

/**
 * Best supported language for an Accept-Language header (RFC 9110 §12.5.4): highest
 * q first, then exact tag, then its primary language.
 */
export function negotiateLocale(header: string | null | undefined): Locale | null {
  if (!header) return null;
  const ranges = header
    .split(',')
    .slice(0, 20)
    .map((part, index) => {
      const [tag, ...params] = part.trim().split(';');
      const q = params.map((p) => /^\s*q=([0-9.]+)\s*$/.exec(p)).find(Boolean);
      return { tag: tag.toLowerCase(), q: q ? Number(q[1]) : 1, index };
    })
    .filter((r) => r.tag && r.tag !== '*' && r.q > 0 && Number.isFinite(r.q))
    .sort((a, b) => b.q - a.q || a.index - b.index);
  for (const range of ranges) {
    const primary = range.tag.split('-')[0];
    if (isLocale(primary)) return primary;
  }
  return null;
}
