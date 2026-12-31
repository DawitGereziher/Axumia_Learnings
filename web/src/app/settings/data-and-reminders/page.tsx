'use client';

// Data saver and review reminders (phase D, docs/REACH.md): smaller videos or sound only, and a
// daily reminder by Telegram or SMS when skills are due for review.

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Bell, MessageCircle, Send, Smartphone, Wifi } from 'lucide-react';
import { useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';

interface Reach {
  data_saver: boolean;
  saver_mode: 'low' | 'audio';
  reminder_channel: 'none' | 'telegram' | 'sms';
  reminder_hour: number;
  sms: { available: boolean; phone: string | null; verifying: boolean };
  telegram: { available: boolean; bot_username: string | null; linked: boolean; username: string | null };
}

const card: React.CSSProperties = {
  background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.25rem', marginBottom: '1rem',
};
const field: React.CSSProperties = {
  padding: '0.55rem 0.7rem', borderRadius: 8, border: '1px solid var(--card-border)', background: 'var(--bg-surface)', color: 'var(--text-primary)',
};

export default function DataAndRemindersPage() {
  const t = useTranslations('pages.reachSettings');
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const [s, setS] = useState<Reach | null>(null);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [tgLink, setTgLink] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) router.push('/login?redirect=%2Fsettings%2Fdata-and-reminders');
  }, [authLoading, user, router]);

  const load = () => {
    setFailed(false);
    authFetch('/api/reach/settings')
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then(setS)
      .catch(() => setFailed(true));
  };
  useEffect(() => { if (user) load(); }, [user]);

  const call = async (path: string, method: string, body?: unknown, done?: string) => {
    setBusy(true);
    setNotice('');
    try {
      const res = await authFetch(path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(typeof data?.message === 'string' ? data.message : '');
      if (data && 'data_saver' in data) setS(data);
      if (done) setNotice(done);
      return data;
    } catch (err) {
      setNotice((err as Error).message || t('saveFailed'));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const save = (patch: Partial<Reach>) => call('/api/reach/settings', 'PATCH', patch, t('saved'));

  if (authLoading || (!s && !failed)) return <PageTemplate><LoadingState /></PageTemplate>;

  return (
    <PageTemplate>
      <div style={{ maxWidth: 760, margin: '0 auto', padding: '2rem 1rem 3rem' }}>
        <h1 style={{ fontSize: 'clamp(1.5rem, 3vw, 2rem)', fontWeight: 800, margin: '0 0 0.25rem', display: 'flex', alignItems: 'center', gap: 10 }}>
          <Smartphone aria-hidden="true" size={26} /> {t('title')}
        </h1>
        <p style={{ color: 'var(--text-secondary)', margin: '0 0 1rem' }}>{t('intro')}</p>
        <p role="status" aria-live="polite" style={{ minHeight: '1.25rem', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>{notice}</p>

        {failed || !s ? <ErrorState onRetry={load} /> : (
          <>
            <section aria-labelledby="saver-h" style={card}>
              <h2 id="saver-h" style={{ fontSize: '1.15rem', fontWeight: 800, margin: '0 0 0.5rem', display: 'flex', alignItems: 'center', gap: 8 }}>
                <Wifi aria-hidden="true" size={20} /> {t('saverTitle')}
              </h2>
              <p style={{ margin: '0 0 0.75rem', color: 'var(--text-secondary)' }}>{t('saverIntro')}</p>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 700 }}>
                <input type="checkbox" checked={s.data_saver} disabled={busy} onChange={(e) => save({ data_saver: e.target.checked })} />
                {t('saverOn')}
              </label>
              <fieldset style={{ border: 'none', padding: 0, margin: '0.75rem 0 0' }} disabled={!s.data_saver || busy}>
                <legend style={{ fontSize: '0.88rem', fontWeight: 700, marginBottom: 4 }}>{t('saverModeLabel')}</legend>
                {(['low', 'audio'] as const).map((m) => (
                  <label key={m} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', margin: '0.3rem 0' }}>
                    <input type="radio" name="saver-mode" checked={s.saver_mode === m} onChange={() => save({ saver_mode: m })} />
                    <span><strong>{t(`saverMode.${m}`)}</strong><br /><span style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>{t(`saverModeHint.${m}`)}</span></span>
                  </label>
                ))}
              </fieldset>
            </section>

            <section aria-labelledby="rem-h" style={card}>
              <h2 id="rem-h" style={{ fontSize: '1.15rem', fontWeight: 800, margin: '0 0 0.5rem', display: 'flex', alignItems: 'center', gap: 8 }}>
                <Bell aria-hidden="true" size={20} /> {t('remindersTitle')}
              </h2>
              <p style={{ margin: '0 0 0.75rem', color: 'var(--text-secondary)' }}>{t('remindersIntro')}</p>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <div>
                  <label htmlFor="rem-channel" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 700 }}>{t('channelLabel')}</label>
                  <select id="rem-channel" value={s.reminder_channel} disabled={busy} style={field}
                    onChange={(e) => save({ reminder_channel: e.target.value as Reach['reminder_channel'] })}>
                    <option value="none">{t('channel.none')}</option>
                    <option value="telegram" disabled={!s.telegram.linked}>{t('channel.telegram')}</option>
                    <option value="sms" disabled={!s.sms.phone || !s.sms.available}>{t('channel.sms')}</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="rem-hour" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 700 }}>{t('hourLabel')}</label>
                  <select id="rem-hour" value={s.reminder_hour} disabled={busy} style={field}
                    onChange={(e) => save({ reminder_hour: Number(e.target.value) })}>
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>{t('hourOption', { hour: String(h).padStart(2, '0') })}</option>
                    ))}
                  </select>
                </div>
              </div>
              <p style={{ margin: '0.5rem 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('remindersHint')}</p>
            </section>

            <section aria-labelledby="tg-h" style={card}>
              <h2 id="tg-h" style={{ fontSize: '1.15rem', fontWeight: 800, margin: '0 0 0.5rem', display: 'flex', alignItems: 'center', gap: 8 }}>
                <Send aria-hidden="true" size={20} /> {t('telegramTitle')}
              </h2>
              {!s.telegram.available ? (
                <p style={{ margin: 0, color: 'var(--text-secondary)' }}>{t('telegramUnavailable')}</p>
              ) : s.telegram.linked ? (
                <>
                  <p style={{ margin: '0 0 0.75rem' }}>{t('telegramLinked', { name: s.telegram.username ? `@${s.telegram.username}` : t('telegramYourChat') })}</p>
                  <button className="btn-ghost" disabled={busy} onClick={() => call('/api/reach/telegram/link', 'DELETE', undefined, t('telegramUnlinked'))}>{t('telegramUnlink')}</button>
                </>
              ) : (
                <>
                  <p style={{ margin: '0 0 0.75rem', color: 'var(--text-secondary)' }}>{t('telegramIntro', { bot: `@${s.telegram.bot_username}` })}</p>
                  {tgLink ? (
                    <p style={{ margin: 0 }}>
                      <a href={tgLink} target="_blank" rel="noopener noreferrer" className="btn-primary">{t('telegramOpen')}</a>
                      <span style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: 6 }}>{t('telegramLinkHint')}</span>
                    </p>
                  ) : (
                    <button className="btn-primary" disabled={busy} onClick={async () => {
                      const r = await call('/api/reach/telegram/link', 'POST');
                      if (r?.url) setTgLink(r.url);
                    }}>{t('telegramLink')}</button>
                  )}
                  <p style={{ margin: '0.75rem 0 0' }}>
                    <button className="btn-ghost" onClick={load} disabled={busy}>{t('telegramCheck')}</button>
                  </p>
                </>
              )}
            </section>

            <section aria-labelledby="sms-h" style={card}>
              <h2 id="sms-h" style={{ fontSize: '1.15rem', fontWeight: 800, margin: '0 0 0.5rem', display: 'flex', alignItems: 'center', gap: 8 }}>
                <MessageCircle aria-hidden="true" size={20} /> {t('smsTitle')}
              </h2>
              {!s.sms.available ? (
                <p style={{ margin: 0, color: 'var(--text-secondary)' }}>{t('smsUnavailable')}</p>
              ) : s.sms.phone ? (
                <>
                  <p style={{ margin: '0 0 0.75rem' }}>{t('smsPhone', { phone: s.sms.phone })}</p>
                  <p style={{ margin: '0 0 0.75rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('smsHowTo')}</p>
                  <button className="btn-ghost" disabled={busy} onClick={() => call('/api/reach/sms/phone', 'DELETE', undefined, t('smsRemoved'))}>{t('smsRemove')}</button>
                </>
              ) : (
                <>
                  <p style={{ margin: '0 0 0.75rem', color: 'var(--text-secondary)' }}>{t('smsIntro')}</p>
                  <form onSubmit={async (e) => {
                    e.preventDefault();
                    const r = await call('/api/reach/sms/phone', 'POST', { phone }, t('smsCodeSent'));
                    if (r) setS((x) => x && { ...x, sms: { ...x.sms, verifying: true } });
                  }} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                    <div>
                      <label htmlFor="sms-phone" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 700 }}>{t('smsPhoneLabel')}</label>
                      <input id="sms-phone" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="09…" required style={field} />
                    </div>
                    <button className="btn-primary" type="submit" disabled={busy}>{t('smsSendCode')}</button>
                  </form>
                  {s.sms.verifying && (
                    <form onSubmit={(e) => { e.preventDefault(); void call('/api/reach/sms/verify', 'POST', { code }, t('smsConfirmed')); }}
                      style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginTop: '0.75rem' }}>
                      <div>
                        <label htmlFor="sms-code" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 700 }}>{t('smsCodeLabel')}</label>
                        <input id="sms-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} required style={field} />
                      </div>
                      <button className="btn-primary" type="submit" disabled={busy}>{t('smsConfirm')}</button>
                    </form>
                  )}
                </>
              )}
            </section>

            <p style={{ margin: 0 }}>
              <Link href="/practice" style={{ color: 'var(--accent-text)', fontWeight: 700 }}>{t('practiceLink')}</Link>
            </p>
          </>
        )}
      </div>
    </PageTemplate>
  );
}
