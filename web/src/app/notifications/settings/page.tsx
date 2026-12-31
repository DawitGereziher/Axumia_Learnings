'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';
import PageTemplate from '@/components/PageTemplate';
import { useAuth } from '@/context/AuthContext';
import {
  NOTIFICATION_CATEGORIES,
  fetchNotificationSettings,
  saveNotificationSettings,
  type DigestFrequency,
  type NotificationCategory,
  type NotificationSettings,
} from '@/lib/notifications';

type Channel = 'email_off' | 'push_off';

/**
 * Which kinds of notification reach the person by email or on their phone, and whether they
 * get a digest (platform checklist part 8). The in-app inbox always keeps every notification,
 * and account messages (sign-in codes, password and payout account changes) always arrive.
 * Each change is saved at once.
 */
export default function NotificationSettingsPage() {
  const t = useTranslations('notificationSettings');
  const router = useRouter();
  const { user, isLoading } = useAuth();
  const [settings, setSettings] = useState<NotificationSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!isLoading && !user) router.replace('/login?redirect=%2Fnotifications%2Fsettings');
  }, [isLoading, user, router]);

  useEffect(() => {
    if (!user) return;
    fetchNotificationSettings()
      .then(setSettings)
      .catch(() => setError(t('loadError')));
  }, [user, t]);

  const save = async (change: Partial<NotificationSettings>) => {
    if (!settings) return;
    const previous = settings;
    setSettings({ ...settings, ...change });
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      setSettings(await saveNotificationSettings(change));
      setSaved(true);
    } catch {
      setSettings(previous);
      setError(t('saveError'));
    } finally {
      setSaving(false);
    }
  };

  const toggle = (channel: Channel, category: NotificationCategory, on: boolean) => {
    if (!settings) return;
    const off = new Set(settings[channel]);
    if (on) off.delete(category);
    else off.add(category);
    void save({ [channel]: [...off] });
  };

  if (isLoading || !user) return null;

  const cell: React.CSSProperties = { padding: '0.85rem 0.75rem', borderTop: '1px solid var(--card-border)', verticalAlign: 'top' };

  return (
    <PageTemplate title={t('title')} subtitle={t('subtitle')}>
      <p style={{ marginBottom: '1.25rem' }}>
        <Link href="/notifications" style={{ color: 'var(--accent-text)' }}>{t('backToInbox')}</Link>
      </p>

      <div aria-live="polite" style={{ minHeight: '1.5rem', marginBottom: '0.75rem' }}>
        {error && <p role="alert" style={{ color: 'var(--error)', margin: 0 }}>{error}</p>}
        {!error && saving && <p style={{ color: 'var(--text-secondary)', margin: 0 }}>{t('saving')}</p>}
        {!error && !saving && saved && <p style={{ color: 'var(--text-secondary)', margin: 0 }}>{t('saved')}</p>}
      </div>

      {!settings ? (
        !error && (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '3rem' }}>
            <Loader2 className="animate-spin" size={28} aria-hidden="true" />
          </div>
        )
      ) : (
        <>
          <section className="card" style={{ padding: '1.25rem', borderRadius: 14, marginBottom: '1.5rem', background: 'var(--card-bg)', border: '1px solid var(--card-border)' }}>
            <h2 style={{ fontSize: '1.1rem', fontWeight: 700, margin: '0 0 0.5rem', color: 'var(--text-primary)' }}>{t('kindsTitle')}</h2>
            <p style={{ color: 'var(--text-secondary)', margin: '0 0 1rem', fontSize: '0.9rem' }}>{t('kindsIntro')}</p>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.92rem' }}>
                <caption className="sr-only">{t('kindsTitle')}</caption>
                <thead>
                  <tr style={{ textAlign: 'left', color: 'var(--text-secondary)' }}>
                    <th scope="col" style={{ padding: '0.5rem 0.75rem' }}>{t('kind')}</th>
                    <th scope="col" style={{ padding: '0.5rem 0.75rem', width: 90 }}>{t('email')}</th>
                    <th scope="col" style={{ padding: '0.5rem 0.75rem', width: 90 }}>{t('push')}</th>
                  </tr>
                </thead>
                <tbody>
                  {NOTIFICATION_CATEGORIES.map((category) => (
                    <tr key={category}>
                      <th scope="row" style={{ ...cell, textAlign: 'left', fontWeight: 600, color: 'var(--text-primary)' }}>
                        {t(`category.${category}.name`)}
                        <span style={{ display: 'block', fontWeight: 400, color: 'var(--text-secondary)', fontSize: '0.85rem', marginTop: 2 }}>
                          {t(`category.${category}.hint`)}
                        </span>
                      </th>
                      {(['email_off', 'push_off'] as const).map((channel) => (
                        <td key={channel} style={cell}>
                          <input
                            type="checkbox"
                            checked={!settings[channel].includes(category)}
                            disabled={saving || (channel === 'push_off' && !settings.pushAvailable)}
                            onChange={(e) => toggle(channel, category, e.target.checked)}
                            aria-label={t(channel === 'email_off' ? 'emailFor' : 'pushFor', { kind: t(`category.${category}.name`) })}
                            style={{ width: 20, height: 20, accentColor: 'var(--accent)' }}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                  <tr>
                    <th scope="row" style={{ ...cell, textAlign: 'left', fontWeight: 600, color: 'var(--text-primary)' }}>
                      {t('category.account.name')}
                      <span style={{ display: 'block', fontWeight: 400, color: 'var(--text-secondary)', fontSize: '0.85rem', marginTop: 2 }}>
                        {t('category.account.hint')}
                      </span>
                    </th>
                    <td style={cell} colSpan={2}><span style={{ color: 'var(--text-secondary)' }}>{t('alwaysOn')}</span></td>
                  </tr>
                </tbody>
              </table>
            </div>
            {!settings.pushAvailable && (
              <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', margin: '1rem 0 0' }}>{t('pushNotReady')}</p>
            )}
          </section>

          <section className="card" style={{ padding: '1.25rem', borderRadius: 14, background: 'var(--card-bg)', border: '1px solid var(--card-border)' }}>
            <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
              <legend style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '0.5rem', color: 'var(--text-primary)' }}>{t('digestTitle')}</legend>
              <p style={{ color: 'var(--text-secondary)', margin: '0 0 1rem', fontSize: '0.9rem' }}>{t('digestIntro')}</p>
              {(['off', 'daily', 'weekly'] as DigestFrequency[]).map((f) => (
                <label key={f} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '0.4rem 0', cursor: 'pointer', color: 'var(--text-primary)' }}>
                  <input
                    type="radio"
                    name="digest"
                    value={f}
                    checked={settings.digest === f}
                    disabled={saving}
                    onChange={() => void save({ digest: f })}
                    style={{ width: 18, height: 18, accentColor: 'var(--accent)' }}
                  />
                  {t(`digest.${f}`)}
                </label>
              ))}
            </fieldset>
          </section>
        </>
      )}
    </PageTemplate>
  );
}
