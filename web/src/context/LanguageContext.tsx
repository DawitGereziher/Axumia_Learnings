'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { useLocale, useNow, useTimeZone } from 'next-intl';
import { usePathname, useRouter } from 'next/navigation';
import {
  CALENDAR_COOKIE,
  LOCALE_COOKIE,
  TIME_ZONE_COOKIE,
  isCalendar,
  isComplete,
  isLocale,
  isTimeZone,
  localeNames,
  locales,
  localisedPath,
  splitLocalePrefix,
  type CalendarId,
  type Locale,
} from '@/i18n/locales';

export interface LanguageOption {
  code: Locale;
  nativeName: string;
  /** False while the translation is incomplete (see completeLocales) */
  complete: boolean;
}

interface PreferencesContextType {
  language: Locale;
  languageOptions: LanguageOption[];
  currentLanguageOption: LanguageOption;
  /** Shows the app in another language and, when signed in, saves it to the account */
  setLanguage: (lang: Locale) => void;
  timeZone: string;
  setTimeZone: (zone: string | null) => void;
  calendar: CalendarId;
  setCalendar: (calendar: CalendarId) => void;
  /** Called by the account sync with a function that saves a change to the account */
  registerSaver: (save: ((change: PreferenceChange) => void) | null) => void;
}

export interface PreferenceChange {
  locale?: Locale;
  time_zone?: string | null;
  calendar?: CalendarId;
}

const YEAR = 60 * 60 * 24 * 365;

export function writeCookie(name: string, value: string | null) {
  const secure = typeof location !== 'undefined' && location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = value === null
    ? `${name}=; Path=/; Max-Age=0; SameSite=Lax${secure}`
    : `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${YEAR}; SameSite=Lax${secure}`;
}

export function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const hit = document.cookie.split('; ').find((c) => c.startsWith(`${name}=`));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : null;
}

const PreferencesContext = createContext<PreferencesContextType | undefined>(undefined);

let saver: ((change: PreferenceChange) => void) | null = null;

/**
 * Language, time zone and calendar for this reader (phase 6). The server renders from
 * cookies, so a change writes the cookie and asks the server to render again.
 */
export function LanguageProvider({ children, calendar }: { children: ReactNode; calendar: CalendarId }) {
  const language = useLocale() as Locale;
  const timeZone = useTimeZone() ?? 'UTC';
  const router = useRouter();
  const pathname = usePathname();
  useNow(); // keeps relative times fresh where used

  // First visit: tell the server the browser's own time zone
  useEffect(() => {
    if (readCookie(TIME_ZONE_COOKIE)) return;
    const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (isTimeZone(browserZone)) {
      writeCookie(TIME_ZONE_COOKIE, browserZone);
      if (browserZone !== timeZone) router.refresh();
    }
  }, [router, timeZone]);

  const setLanguage = useCallback((lang: Locale) => {
    if (!isLocale(lang)) return;
    writeCookie(LOCALE_COOKIE, lang);
    saver?.({ locale: lang });
    const [prefix, rest] = splitLocalePrefix(pathname ?? '/');
    if (prefix) {
      router.replace(localisedPath(lang, rest) + window.location.search);
    }
    router.refresh();
  }, [pathname, router]);

  const setTimeZone = useCallback((zone: string | null) => {
    if (zone !== null && !isTimeZone(zone)) return;
    writeCookie(TIME_ZONE_COOKIE, zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
    saver?.({ time_zone: zone });
    router.refresh();
  }, [router]);

  const setCalendar = useCallback((next: CalendarId) => {
    if (!isCalendar(next)) return;
    writeCookie(CALENDAR_COOKIE, next);
    saver?.({ calendar: next });
    router.refresh();
  }, [router]);

  const value = useMemo<PreferencesContextType>(() => {
    const languageOptions = locales.map((code) => ({ code, nativeName: localeNames[code], complete: isComplete(code) }));
    return {
      language,
      languageOptions,
      currentLanguageOption: languageOptions.find((o) => o.code === language) ?? languageOptions[0],
      setLanguage,
      timeZone,
      setTimeZone,
      calendar,
      setCalendar,
      registerSaver: (save) => { saver = save; },
    };
  }, [language, timeZone, calendar, setLanguage, setTimeZone, setCalendar]);

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function useLanguage() {
  const context = useContext(PreferencesContext);
  if (!context) throw new Error('useLanguage must be used within a LanguageProvider');
  return context;
}
