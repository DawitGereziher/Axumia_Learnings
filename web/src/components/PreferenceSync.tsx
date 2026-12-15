'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { useLanguage, writeCookie, readCookie } from '@/context/LanguageContext';
import { usersApi } from '@/lib/api';
import {
  CALENDAR_COOKIE,
  LOCALE_COOKIE,
  TIME_ZONE_COOKIE,
  isCalendar,
  isLocale,
  isTimeZone,
} from '@/i18n/locales';

/**
 * Keeps the account's language, time zone and calendar and this browser's in step
 * (phase 6, N-06). After sign-in the account wins; a language chosen before signing
 * in is saved to an account that has none yet.
 */
export default function PreferenceSync() {
  const { user } = useAuth();
  const { registerSaver } = useLanguage();
  const router = useRouter();
  const userId = user?.id;

  useEffect(() => {
    if (!userId) {
      registerSaver(null);
      return;
    }
    registerSaver((change) => {
      usersApi.updatePreferences(change).catch(() => undefined);
    });
    let cancelled = false;
    usersApi.getProfile().then((profile) => {
      if (cancelled || !profile) return;
      let changed = false;
      const browserLocale = readCookie(LOCALE_COOKIE);
      if (isLocale(profile.locale)) {
        if (profile.locale !== browserLocale) {
          writeCookie(LOCALE_COOKIE, profile.locale);
          changed = true;
        }
      } else if (isLocale(browserLocale)) {
        usersApi.updatePreferences({ locale: browserLocale }).catch(() => undefined);
      }
      if (isTimeZone(profile.time_zone) && profile.time_zone !== readCookie(TIME_ZONE_COOKIE)) {
        writeCookie(TIME_ZONE_COOKIE, profile.time_zone);
        changed = true;
      }
      if (isCalendar(profile.calendar) && profile.calendar !== (readCookie(CALENDAR_COOKIE) ?? 'gregory')) {
        writeCookie(CALENDAR_COOKIE, profile.calendar);
        changed = true;
      }
      if (changed) router.refresh();
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [userId, registerSaver, router]);

  return null;
}
