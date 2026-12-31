'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { Building2, Loader2 } from 'lucide-react';

const API = process.env.NEXT_PUBLIC_API_URL || '';

async function call<T>(path: string, body: unknown): Promise<{ ok: boolean; data: T }> {
  const res = await fetch(`${API}/api/sso/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'omit',
    body: JSON.stringify(body),
  });
  return { ok: res.ok, data: (await res.json().catch(() => ({}))) as T };
}

/** Sign in with a school's or company's own account (phase G). */
export default function SsoPage() {
  const t = useTranslations('sso');
  const [email, setEmail] = useState('');
  const [found, setFound] = useState<{ organisation: string; auto_join: boolean } | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const check = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const r = await call<{ sso: boolean; organisation?: string; auto_join?: boolean }>('lookup', { email });
      if (r.ok && r.data.sso) setFound({ organisation: r.data.organisation!, auto_join: !!r.data.auto_join });
      else setMessage(t('notSetUp'));
    } catch {
      setMessage(t('failed'));
    } finally {
      setBusy(false);
    }
  };

  const go = async () => {
    setBusy(true);
    try {
      const r = await call<{ redirect_url?: string }>('start', { email });
      if (r.ok && r.data.redirect_url) {
        window.location.assign(r.data.redirect_url);
        return;
      }
      setMessage(t('providerDown'));
    } catch {
      setMessage(t('failed'));
    }
    setBusy(false);
  };

  return (
    <PageTemplate>
    <main style={{ maxWidth: 460, margin: '0 auto', padding: '3rem 1.25rem', display: 'grid', gap: '1rem' }}>
      <h1 style={{ display: 'flex', gap: 10, alignItems: 'center', margin: 0 }}>
        <Building2 aria-hidden size={26} /> {t('title')}
      </h1>
      <p style={{ margin: 0, color: 'var(--text-secondary)' }}>{t('intro')}</p>
      {!found ? (
        <form onSubmit={check} style={{ display: 'grid', gap: '0.75rem' }}>
          <label htmlFor="sso-email" style={{ fontWeight: 600 }}>{t('email')}</label>
          <input id="sso-email" type="email" required autoComplete="email" className="input-field" value={email} onChange={(e) => setEmail(e.target.value)} />
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? <Loader2 aria-hidden size={16} className="spin" /> : null} {t('continue')}
          </button>
        </form>
      ) : (
        <section style={{ display: 'grid', gap: '0.75rem', border: '1px solid var(--card-border)', borderRadius: 12, padding: '1rem' }}>
          <p style={{ margin: 0, fontWeight: 700 }}>{t('signsInWith', { org: found.organisation })}</p>
          {found.auto_join && <p style={{ margin: 0, color: 'var(--text-secondary)' }}>{t('joinNote', { org: found.organisation })}</p>}
          <button type="button" className="btn-primary" onClick={go} disabled={busy}>{t('goTo', { org: found.organisation })}</button>
          <button type="button" className="btn-ghost" onClick={() => setFound(null)}>{t('otherEmail')}</button>
        </section>
      )}
      {message && <p role="alert" style={{ margin: 0, color: 'var(--error)' }}>{message}</p>}
      <p style={{ margin: 0 }}><Link href="/login">{t('back')}</Link></p>
    </main>
    </PageTemplate>
  );
}
