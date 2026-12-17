/**
 * Languages, time zones and calendars the platform supports (phase 6, N-02…N-06).
 * Keep SUPPORTED_LOCALES in step with web/src/i18n/locales.ts and mobile/lib/l10n.
 */
export const SUPPORTED_LOCALES = [
  'en',
  'am',
  'om',
  'ti',
  'ar',
  'fr',
  'es',
  'de',
] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

/** Languages written right to left. */
export const RTL_LOCALES: readonly SupportedLocale[] = ['ar'];

export const CALENDARS = ['gregory', 'ethiopic'] as const;
export type Calendar = (typeof CALENDARS)[number];

export function isSupportedLocale(value: unknown): value is SupportedLocale {
  return (
    typeof value === 'string' &&
    (SUPPORTED_LOCALES as readonly string[]).includes(value)
  );
}

/**
 * A BCP 47 tag that is well formed (language, optional script and region), for caption
 * and transcript languages, which may be any language and not only the interface ones.
 */
export function isLanguageTag(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 16) return false;
  if (!/^[a-zA-Z]{2,3}(-[a-zA-Z]{4})?(-([a-zA-Z]{2}|\d{3}))?$/.test(value)) {
    return false;
  }
  try {
    return Intl.getCanonicalLocales(value).length === 1;
  } catch {
    return false;
  }
}

/** Canonical form of a tag ("pt-br" -> "pt-BR"). */
export function canonicalLanguageTag(value: string): string {
  return Intl.getCanonicalLocales(value)[0];
}

let zones: Set<string> | null = null;

/** A name from the IANA time zone database that this runtime knows. */
export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 64) return false;
  zones ??= new Set([...Intl.supportedValuesOf('timeZone'), 'UTC']);
  if (zones.has(value)) return true;
  // Accept aliases the runtime resolves (e.g. "Asia/Calcutta"), never arbitrary offsets
  if (!/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){1,2}$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function isCalendar(value: unknown): value is Calendar {
  return (
    typeof value === 'string' &&
    (CALENDARS as readonly string[]).includes(value)
  );
}
