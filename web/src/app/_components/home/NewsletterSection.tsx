'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Mail, Loader2 } from 'lucide-react';
import { authFetch } from '@/lib/auth';
import { responseError } from '@/lib/http';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Newsletter sign-up above the footer. The API gives the same answer for every address. */
export function NewsletterSection() {
  const t = useTranslations('newsletter');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setError(null);
    const address = email.trim();
    if (!EMAIL.test(address)) {
      setError(t('invalidEmail'));
      return;
    }
    setBusy(true);
    try {
      const res = await authFetch('/api/newsletter/subscribe', {
        method: 'POST',
        body: JSON.stringify({ email: address, source: 'web_footer' }),
      });
      if (!res.ok) {
        setError(res.status === 429 ? await responseError(res, t('error')) : t('error'));
        return;
      }
      // The same thanks for every address: the API never says whether it was already on the list.
      setMessage(t('thanks'));
      setEmail('');
    } catch {
      setError(t('error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="newsletter-title" style={{ padding: '4rem 0' }}>
      <div className="container" style={{ maxWidth: 720, textAlign: 'center' }}>
        <Mail size={32} aria-hidden="true" style={{ color: 'var(--accent-text)', marginBottom: '0.75rem' }} />
        <h2 id="newsletter-title" style={{ fontSize: 'clamp(1.5rem, 3vw, 2rem)', fontWeight: 800, margin: '0 0 0.5rem', color: 'var(--text-primary)' }}>
          {t('title')}
        </h2>
        <p style={{ color: 'var(--text-secondary)', margin: '0 0 1.5rem' }}>{t('subtitle')}</p>
        <form onSubmit={submit} noValidate style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', justifyContent: 'center' }}>
          <label htmlFor="newsletter-email" className="sr-only">{t('emailLabel')}</label>
          <input
            id="newsletter-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t('emailPlaceholder')}
            aria-describedby="newsletter-consent"
            aria-invalid={error ? true : undefined}
            style={{
              flex: '1 1 260px', maxWidth: 400, padding: '0.8rem 1.1rem', borderRadius: 999,
              border: '1px solid var(--card-border)', background: 'var(--card-bg)', color: 'var(--text-primary)',
            }}
          />
          <button type="submit" className="btn-primary" disabled={busy}
            style={{ padding: '0.8rem 1.5rem', borderRadius: 999, display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
            {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : null}
            {busy ? t('subscribing') : t('subscribe')}
          </button>
        </form>
        <p id="newsletter-consent" style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.9rem', lineHeight: 1.6 }}>
          {t.rich('consent', {
            privacy: (chunks) => <Link href="/privacy" style={{ color: 'var(--accent-text)' }}>{chunks}</Link>,
          })}
        </p>
        <div aria-live="polite" style={{ minHeight: '1.5rem', marginTop: '0.5rem' }}>
          {message && <p style={{ color: 'var(--success, #16a34a)', fontWeight: 600 }}>{message}</p>}
          {error && <p role="alert" style={{ color: 'var(--error)', fontWeight: 600 }}>{error}</p>}
        </div>
      </div>
    </section>
  );
}
