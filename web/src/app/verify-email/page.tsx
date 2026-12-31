'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useAuth } from '@/context/AuthContext';
import { resendVerificationEmail, verifyEmail } from '@/lib/auth';

/** Only same-site paths are followed afterwards, so a crafted link cannot send people elsewhere. */
function safeTarget(target: string | null): string | null {
  return target && target.startsWith('/') && !target.startsWith('//') && !target.startsWith('/\\') ? target : null;
}

/**
 * Email verification (S-01). Sign-up and "resend" email a 6-digit code; entering it here calls
 * POST /auth/verify-email. Routes that need a confirmed address answer 403 EMAIL_NOT_VERIFIED until then.
 */
function VerifyEmailContent() {
  const t = useTranslations('pages.verifyEmail');
  const { user, isLoading, refresh } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const next = safeTarget(params.get('redirect'));
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(params.get('sent') === '1' ? t('codeSentAfterSignUp') : '');
  const [done, setDone] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = code.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(clean)) {
      setError(t('codeFormat'));
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await verifyEmail(clean);
      await refresh();
      setDone(true);
    } catch (err) {
      const e2 = err as { code?: string; message?: string };
      setError(e2?.code === 'CODE_INVALID' ? t('codeInvalid') : e2?.message || t('genericError'));
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setResending(true);
    setError('');
    setNotice('');
    try {
      await resendVerificationEmail();
      setNotice(t('codeResent'));
    } catch (err) {
      const e2 = err as { code?: string; message?: string };
      if (e2?.code === 'ALREADY_VERIFIED') {
        await refresh();
        setDone(true);
      } else {
        setError(e2?.message || t('resendFailed'));
      }
    } finally {
      setResending(false);
    }
  };

  const alreadyVerified = !isLoading && user?.isEmailVerified;
  const continueTo = next ?? '/dashboard';

  return (
    <main id="main-content" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '2rem 1.5rem' }}>
      <div className="glass" style={{ width: '100%', maxWidth: 440, borderRadius: 20, padding: '2.5rem' }}>
        {done || alreadyVerified ? (
          <div role="status" style={{ textAlign: 'center' }}>
            <div aria-hidden="true" style={{ fontSize: '3rem', marginBottom: '1rem' }}>✅</div>
            <h1 style={{ fontFamily: 'Outfit,sans-serif', fontWeight: 700, fontSize: '1.4rem', marginBottom: '0.75rem' }}>{t('verifiedTitle')}</h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginBottom: '1.5rem' }}>{t('verifiedBody')}</p>
            <button type="button" className="btn-primary" style={{ width: '100%' }} onClick={() => router.push(continueTo)}>
              {t('continue')}
            </button>
          </div>
        ) : (
          <>
            <h1 style={{ fontFamily: 'Outfit,sans-serif', fontWeight: 700, fontSize: '1.6rem', marginBottom: 6 }}>{t('title')}</h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginBottom: '1.75rem' }}>
              {user?.email
                ? t.rich('introWithEmail', { email: user.email, strong: (chunks) => <strong>{chunks}</strong> })
                : t('intro')}
            </p>
            <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div>
                <label htmlFor="verify-email-code" style={{ display: 'block', fontSize: '0.83rem', fontWeight: 600, marginBottom: 6 }}>{t('codeLabel')}</label>
                <input
                  id="verify-email-code"
                  className="input-field"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={9}
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="123456"
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? 'verify-email-error' : undefined}
                  style={{ letterSpacing: '0.3em', fontSize: '1.2rem', textAlign: 'center' }}
                />
              </div>
              {error && <p id="verify-email-error" role="alert" style={{ color: 'var(--error)', fontSize: '0.875rem', margin: 0 }}>{error}</p>}
              {notice && <p role="status" style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', margin: 0 }}>{notice}</p>}
              <button type="submit" className="btn-primary" disabled={busy} style={{ width: '100%', opacity: busy ? 0.7 : 1 }}>
                {busy ? t('verifying') : t('verify')}
              </button>
            </form>
            <button
              type="button"
              onClick={resend}
              disabled={resending}
              className="btn-secondary"
              style={{ width: '100%', marginTop: '0.75rem', opacity: resending ? 0.7 : 1 }}
            >
              {resending ? t('resending') : t('resend')}
            </button>
            <Link href={continueTo} style={{ display: 'block', textAlign: 'center', marginTop: '1.25rem', color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
              {t('later')}
            </Link>
          </>
        )}
      </div>
    </main>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense>
      <VerifyEmailContent />
    </Suspense>
  );
}
