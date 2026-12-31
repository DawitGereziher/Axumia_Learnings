import type { Locale } from './locales';

type Messages = { [key: string]: string | Messages };

/** English holds every message; another language only overrides what it has translated. */
export function withFallback(base: Messages, overrides: Messages): Messages {
  const out: Messages = { ...base };
  for (const [key, value] of Object.entries(overrides)) {
    const current = out[key];
    if (typeof value === 'string') {
      if (typeof current === 'string' || current === undefined) out[key] = value;
    } else if (current && typeof current === 'object') {
      out[key] = withFallback(current, value);
    }
  }
  return out;
}

export async function loadMessages(locale: Locale): Promise<Messages> {
  const en = (await import('../../messages/en.json')).default as Messages;
  if (locale === 'en') return en;
  const own = (await import(`../../messages/${locale}.json`)).default as Messages;
  return withFallback(en, own);
}
