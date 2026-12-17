'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { requestPasswordReset } from '@/lib/auth';

export default function ForgotPasswordPage() {
  const t = useTranslations('auth');
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await requestPasswordReset(email.trim());
      setSent(true);
    } catch {
      setError(t('genericError'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <main id="main-content" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '2rem 1.5rem' }}>
      <div className="glass" style={{ width: '100%', maxWidth: 420, borderRadius: 20, padding: '2.5rem' }}>
        {sent ? (
          <div role="status" style={{ textAlign: 'center' }}>
            <div aria-hidden="true" style={{ fontSize: '3rem', marginBottom: '1rem' }}>📧</div>
            <h1 style={{ fontFamily: 'Outfit,sans-serif', fontWeight: 700, fontSize: '1.4rem', marginBottom: '0.75rem' }}>{t('checkEmailTitle')}</h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginBottom: '1.5rem' }}>
              {t.rich('checkEmailBody', { email, strong: (chunks) => <strong>{chunks}</strong> })}
            </p>
            <Link href="/login" className="btn-primary" style={{ width: '100%' }}>{t('backToSignIn')}</Link>
          </div>
        ) : (
          <>
            <h1 style={{ fontFamily: 'Outfit,sans-serif', fontWeight: 700, fontSize: '1.6rem', marginBottom: 6 }}>{t('resetTitle')}</h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginBottom: '1.75rem' }}>{t('resetIntro')}</p>
            <form onSubmit={handleSubmit} noValidate={false} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div>
                <label htmlFor="reset-email" style={{ display: 'block', fontSize: '0.83rem', fontWeight: 600, marginBottom: 6 }}>{t('email')}</label>
                <input id="reset-email" type="email" required autoComplete="email" className="input-field"
                  placeholder={t('emailPlaceholder')} value={email} onChange={e => setEmail(e.target.value)}
                  aria-invalid={error ? true : undefined} aria-describedby={error ? 'reset-error' : undefined} />
              </div>
              {error && <p id="reset-error" role="alert" style={{ color: 'var(--error)', fontSize: '0.875rem' }}>{error}</p>}
              <button type="submit" className="btn-primary" disabled={loading} style={{ width: '100%', opacity: loading ? 0.7 : 1 }}>
                {loading ? t('sending') : t('sendResetLink')}
              </button>
            </form>
            <Link href="/login" style={{ display: 'block', textAlign: 'center', marginTop: '1.25rem', color: 'var(--text-secondary)', fontSize: '0.875rem', textDecoration: 'none' }}>
              <span aria-hidden="true" className="flip-rtl" style={{ display: 'inline-block' }}>←</span> {t('backToSignIn')}
            </Link>
          </>
        )}
      </div>
    </main>
  );
}
