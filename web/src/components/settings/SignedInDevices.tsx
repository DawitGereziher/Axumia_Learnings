'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Laptop, Loader2, LogOut, Smartphone } from 'lucide-react';
import { authFetch } from '@/lib/auth';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

interface AccountSession {
  id: string;
  current: boolean;
  browser: string | null;
  os: string | null;
  kind: 'web' | 'app' | 'unknown';
  ip: string | null;
  signed_in_at: string;
  last_active_at: string;
}

/**
 * Every device and browser the account is signed in on, from the server (checklist part 12):
 * sign one out, or sign out everywhere except here.
 */
export default function SignedInDevices() {
  const t = useTranslations('ui.signedInDevices');
  const format = useFormatter();
  const [sessions, setSessions] = useState<AccountSession[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await authFetch(`${API}/api/users/me/sessions`);
      if (!res.ok) throw new Error(String(res.status));
      setSessions((await res.json()) as AccountSession[]);
    } catch {
      setMessage({ ok: false, text: t('loadError') });
      setSessions([]);
    }
  }, [t]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the list from the API
  useEffect(() => { void load(); }, [load]);

  const signOut = async (s: AccountSession) => {
    if (s.current) return;
    setBusy(s.id);
    setMessage(null);
    try {
      const res = await authFetch(`${API}/api/users/me/sessions/${encodeURIComponent(s.id)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(String(res.status));
      setMessage({ ok: true, text: t('signedOutOne', { device: label(s) }) });
      void load();
    } catch {
      setMessage({ ok: false, text: t('actionError') });
    } finally {
      setBusy(null);
    }
  };

  const signOutOthers = async () => {
    if (!confirm(t('othersConfirm'))) return;
    setBusy('others');
    setMessage(null);
    try {
      const res = await authFetch(`${API}/api/users/me/sessions/sign-out-others`, { method: 'POST' });
      if (!res.ok) throw new Error(String(res.status));
      const { revoked } = (await res.json()) as { revoked: number };
      setMessage({ ok: true, text: t('signedOutOthers', { count: revoked }) });
      void load();
    } catch {
      setMessage({ ok: false, text: t('actionError') });
    } finally {
      setBusy(null);
    }
  };

  const label = (s: AccountSession) => {
    if (s.browser && s.os) return t('deviceOn', { browser: s.browser, os: s.os });
    return s.browser ?? s.os ?? t('unknownDevice');
  };

  const others = (sessions ?? []).filter((s) => !s.current).length;

  return (
    <div>
      <div aria-live="polite">
        {message && (
          <p role={message.ok ? undefined : 'alert'} style={{
            background: message.ok ? 'rgba(16,185,129,0.1)' : 'rgba(239,68,68,0.1)',
            border: `1px solid ${message.ok ? 'rgba(16,185,129,0.3)' : 'rgba(239,68,68,0.3)'}`,
            color: message.ok ? 'var(--success)' : 'var(--error)',
            borderRadius: 10, padding: '0.65rem 0.9rem', fontSize: '0.82rem', margin: '0 0 1rem',
          }}>
            {message.text}
          </p>
        )}
      </div>

      {sessions === null ? (
        <div role="status" style={{ display: 'flex', justifyContent: 'center', padding: '1rem' }}>
          <Loader2 className="animate-spin" size={20} aria-hidden="true" />
          <span className="sr-only">{t('loading')}</span>
        </div>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 1.25rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {sessions.map((s) => (
            <li key={s.id} style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap',
              padding: '0.75rem 1rem', background: 'var(--card-bg)', borderRadius: 12, border: '1px solid var(--card-border)',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
                <div aria-hidden="true" style={{
                  width: 32, height: 32, borderRadius: 8, background: 'var(--info-soft)', color: 'var(--info)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                }}>
                  {s.kind === 'app' || s.os === 'Android' || s.os === 'iOS' ? <Smartphone size={16} /> : <Laptop size={16} />}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--text-primary)' }}>{label(s)}</div>
                  <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
                    {t('lastActive', { when: format.relativeTime(new Date(s.last_active_at)) })}
                    {' · '}
                    {t('signedIn', { when: format.dateTime(new Date(s.signed_in_at), { dateStyle: 'medium' }) })}
                    {s.ip ? ` · ${s.ip}` : ''}
                  </div>
                </div>
              </div>
              {s.current ? (
                <span style={{ background: 'rgba(16,185,129,0.15)', color: 'var(--success)', borderRadius: 999, padding: '2px 8px', fontSize: '0.7rem', fontWeight: 800 }}>
                  {t('thisDevice')}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => signOut(s)}
                  disabled={busy !== null}
                  aria-label={t('signOutDevice', { device: label(s) })}
                  style={{ background: 'transparent', border: '1px solid var(--card-border)', color: 'var(--text-secondary)', borderRadius: 8, padding: '0.35rem 0.75rem', fontSize: '0.78rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                >
                  {busy === s.id ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
                  {t('signOut')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <button
        type="button"
        onClick={signOutOthers}
        disabled={busy !== null || others === 0}
        style={{
          background: 'transparent', border: '1px solid rgba(239,68,68,0.3)', color: 'var(--error)', borderRadius: 10,
          padding: '0.6rem 1.1rem', fontSize: '0.82rem', fontWeight: 700,
          cursor: busy !== null || others === 0 ? 'not-allowed' : 'pointer',
          display: 'inline-flex', alignItems: 'center', gap: '0.4rem', opacity: others === 0 ? 0.6 : 1,
        }}
      >
        {busy === 'others' ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <LogOut size={14} aria-hidden="true" />}
        {t('signOutOthers')}
      </button>
    </div>
  );
}
