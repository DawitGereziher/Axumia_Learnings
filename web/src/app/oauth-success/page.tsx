'use client';

import React, { Suspense, useEffect, useRef } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { exchangeOAuthCode } from '@/lib/auth';
import { useAuth } from '@/context/AuthContext';
import { useTranslations } from 'next-intl';

function OAuthSuccessInner() {
  const t = useTranslations('pages.oauthSuccess');
  const params = useSearchParams();
  const router = useRouter();
  const { refresh } = useAuth();
  const exchanged = useRef(false); // prevent double-fire in React strict mode

  useEffect(() => {
    if (exchanged.current) return;
    exchanged.current = true;

    const code = params.get('code');

    if (!code) {
      router.replace('/login?error=oauth_failed');
      return;
    }

    // Exchange the one-time code for session cookies. The code only works in the browser that
    // started the sign-in (the API checks a binding cookie), and tokens never appear in the URL.
    exchangeOAuthCode(code)
      .then(async (result) => {
        if (result.mfaRequired) {
          // Accounts with two-step verification finish on the sign-in page.
          sessionStorage.setItem('axm_mfa_challenge', result.mfaToken);
          router.replace('/login?mfa=1');
          return;
        }
        await refresh();
        router.replace('/dashboard');
      })
      .catch(() => {
        router.replace('/login?error=oauth_failed');
      });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ textAlign: 'center' }}>
        <div style={{
          width: 48, height: 48, borderRadius: '50%',
          border: '3px solid #0c3b2e', borderTopColor: 'transparent',
          animation: 'spin 0.8s linear infinite', margin: '0 auto 1rem',
        }} />
        <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>{t('completingSignIn')}</p>
      </div>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </main>
  );
}

export default function OAuthSuccessPage() {
  return (
    <Suspense>
      <OAuthSuccessInner />
    </Suspense>
  );
}
