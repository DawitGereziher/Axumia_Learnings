'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { exchangeSsoCode } from '@/lib/auth';
import { useAuth } from '@/context/AuthContext';

/** The organisation's identity provider sent the person back with a one-time code in the fragment. */
export default function SsoDonePage() {
  const t = useTranslations('sso');
  const router = useRouter();
  const { refresh } = useAuth();
  const started = useRef(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const code = new URLSearchParams(window.location.hash.slice(1)).get('code');
    window.history.replaceState(null, '', window.location.pathname);
    if (!code) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFailed(true);
      return;
    }
    exchangeSsoCode(code)
      .then(async (r) => {
        if (r.mfaRequired) {
          // Accounts with two-step verification finish on the sign-in page.
          sessionStorage.setItem('axm_mfa_challenge', r.mfaToken);
          router.replace('/login?mfa=1');
          return;
        }
        await refresh();
        router.replace('/dashboard');
      })
      .catch(() => setFailed(true));
  }, [router, refresh]);

  return (
    <PageTemplate>
    <main style={{ maxWidth: 460, margin: '0 auto', padding: '3rem 1.25rem' }}>
      {failed ? (
        <>
          <h1>{t('doneFailed')}</h1>
          <p><Link href="/sso">{t('tryAgain')}</Link></p>
        </>
      ) : (
        <p role="status">{t('signingIn')}</p>
      )}
    </main>
    </PageTemplate>
  );
}
