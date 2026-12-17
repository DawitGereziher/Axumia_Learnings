'use client';

import { useId, useMemo, useState } from 'react';
import { useFormatter, useNow, useTranslations } from 'next-intl';
import { useLanguage } from '@/context/LanguageContext';
import { calendars, isLocale, type CalendarId } from '@/i18n/locales';


const field: React.CSSProperties = {
  width: '100%',
  padding: '0.65rem 0.8rem',
  borderRadius: 10,
  background: 'var(--bg-secondary)',
  border: '1px solid var(--card-border)',
  color: 'var(--text-primary)',
  fontSize: '0.92rem',
};

/** Every IANA zone the browser knows, falling back to a short list on old browsers. */
function allTimeZones(): string[] {
  try {
    const list = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone');
    if (list?.length) return list;
  } catch {
    /* fall through */
  }
  return ['Africa/Addis_Ababa', 'Africa/Nairobi', 'Africa/Cairo', 'Europe/London', 'Europe/Berlin', 'Asia/Dubai', 'America/New_York', 'UTC'];
}

/**
 * Language, time zone and calendar for dates (phase 6, N-03 and N-06). Changes apply at
 * once and, when signed in, are saved to the account so other devices follow.
 */
export default function RegionSettings() {
  const t = useTranslations('ui.settingsRegion');
  const format = useFormatter();
  const now = useNow();
  const uid = useId();
  const { language, languageOptions, setLanguage, timeZone, setTimeZone, calendar, setCalendar } = useLanguage();
  const zones = useMemo(() => allTimeZones(), []);
  const deviceZone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);
  const [zoneChoice, setZoneChoice] = useState(timeZone);

  const preview = format.dateTime(now, { dateStyle: 'full', timeStyle: 'short' });

  return (
    <section aria-labelledby={`${uid}-h`} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', maxWidth: 560 }}>
      <div>
        <h2 id={`${uid}-h`} style={{ fontWeight: 800, fontSize: '1.2rem', margin: '0 0 0.35rem', color: 'var(--text-primary)' }}>
          {t('heading')}
        </h2>
        <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.88rem' }}>{t('intro')}</p>
      </div>

      <div>
        <label htmlFor={`${uid}-lang`} style={{ display: 'block', fontWeight: 700, fontSize: '0.85rem', marginBottom: 6 }}>{t('language')}</label>
        <select
          id={`${uid}-lang`}
          value={language}
          onChange={(e) => { if (isLocale(e.target.value)) setLanguage(e.target.value); }}
          style={field}
        >
          {languageOptions.map((o) => (
            <option key={o.code} value={o.code} lang={o.code}>{o.nativeName}</option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor={`${uid}-tz`} style={{ display: 'block', fontWeight: 700, fontSize: '0.85rem', marginBottom: 6 }}>{t('timeZone')}</label>
        <select
          id={`${uid}-tz`}
          value={zoneChoice}
          aria-describedby={`${uid}-tz-hint`}
          onChange={(e) => {
            const v = e.target.value;
            setZoneChoice(v);
            setTimeZone(v === '' ? null : v);
          }}
          style={field}
        >
          <option value="">{t('deviceZone', { zone: deviceZone })}</option>
          {!zones.includes(zoneChoice) && zoneChoice && <option value={zoneChoice}>{zoneChoice}</option>}
          {zones.map((z) => (
            <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>
          ))}
        </select>
        <span id={`${uid}-tz-hint`} style={{ fontSize: '0.78rem', color: 'var(--text-muted, #94a3b8)' }}>{t('timeZoneHint')}</span>
      </div>

      <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
        <legend style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: 6 }}>{t('calendar')}</legend>
        <div style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap' }}>
          {calendars.map((c: CalendarId) => (
            <label key={c} style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.9rem', cursor: 'pointer' }}>
              <input type="radio" name={`${uid}-cal`} value={c} checked={calendar === c} onChange={() => setCalendar(c)} />
              {t('calendarName', { calendar: c })}
            </label>
          ))}
        </div>
      </fieldset>

      <p role="status" style={{ margin: 0, padding: '0.75rem 1rem', borderRadius: 10, background: 'var(--bg-secondary)', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
        {t('preview', { date: preview })}
      </p>
    </section>
  );
}
