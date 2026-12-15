'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { AuthApiError, resetPassword } from '@/lib/auth';

/** Opened from the reset email. The token stays in the address only until the form is sent. */
function ResetForm() {
  const t = useTranslations('auth');
  const token = useSearchParams().get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password !== confirm) {
      setError(t('passwordsDiffer'));
      return;
    }
    setLoading(true);
    try {
      await resetPassword(token, password);
      // Drop the used token from the address and history.
      window.history.replaceState({}, '', window.location.pathname);
      setDone(true);
    } catch (caught) {
      const err = caught as AuthApiError;
      setError(err.code === 'TOKEN_INVALID' ? t('resetLinkInvalid') : err.message || t('genericError'));
    } finally {
      setLoading(false);
    }
  };

  if (!token) {
    return (
      <div role="alert">
        <h1 style={{ fontFamily: 'Outfit,sans-serif', fontWeight: 700, fontSize: '1.4rem', marginBottom: '0.75rem' }}>{t('resetLinkInvalid')}</h1>
        <Link href="/forgot-password" className="btn-primary" style={{ width: '100%' }}>{t('sendResetLink')}</Link>
      </div>
    );
  }

  if (done) {
    return (
      <div role="status" style={{ textAlign: 'center' }}>
        <h1 style={{ fontFamily: 'Outfit,sans-serif', fontWeight: 700, fontSize: '1.4rem', marginBottom: '0.75rem' }}>{t('resetDoneTitle')}</h1>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginBottom: '1.5rem' }}>{t('resetDoneBody')}</p>
        <Link href="/login" className="btn-primary" style={{ width: '100%' }}>{t('backToSignIn')}</Link>
      </div>
    );
  }

  return (
    <>
      <h1 style={{ fontFamily: 'Outfit,sans-serif', fontWeight: 700, fontSize: '1.6rem', marginBottom: 6 }}>{t('newPasswordTitle')}</h1>
      <p id="new-password-hint" style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginBottom: '1.75rem' }}>{t('passwordHint')}</p>
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div>
          <label htmlFor="new-password" style={{ display: 'block', fontSize: '0.83rem', fontWeight: 600, marginBottom: 6 }}>{t('newPassword')}</label>
          <input id="new-password" type="password" required minLength={8} autoComplete="new-password" className="input-field"
            aria-describedby="new-password-hint" value={password} onChange={e => setPassword(e.target.value)} />
        </div>
        <div>
          <label htmlFor="confirm-password" style={{ display: 'block', fontSize: '0.83rem', fontWeight: 600, marginBottom: 6 }}>{t('confirmPassword')}</label>
          <input id="confirm-password" type="password" required autoComplete="new-password" className="input-field"
            aria-invalid={error ? true : undefined} aria-describedby={error ? 'new-password-error' : undefined}
            value={confirm} onChange={e => setConfirm(e.target.value)} />
        </div>
        {error && <p id="new-password-error" role="alert" style={{ color: 'var(--error)', fontSize: '0.875rem' }}>{error}</p>}
        <button type="submit" className="btn-primary" disabled={loading} style={{ width: '100%', opacity: loading ? 0.7 : 1 }}>
          {loading ? t('saving') : t('setNewPassword')}
        </button>
      </form>
    </>
  );
}

export default function ResetPasswordPage() {
  return (
    <main id="main-content" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '2rem 1.5rem' }}>
      <div className="glass" style={{ width: '100%', maxWidth: 420, borderRadius: 20, padding: '2.5rem' }}>
        <Suspense fallback={null}>
          <ResetForm />
        </Suspense>
      </div>
    </main>
  );
}
