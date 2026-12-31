'use client';

// The Telegram mini app's entry (phase D, docs/REACH.md). Telegram opens this page with signed
// launch data in the URL fragment (#tgWebAppData=…); it becomes a session kept in memory, then the
// learner moves on in-app to their daily practice.

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Loader2, Send } from 'lucide-react';
import { AuthApiError, startTelegramSession } from '@/lib/auth';
import { useAuth } from '@/context/AuthContext';

export default function TelegramMiniAppPage() {
  const t = useTranslations('pages.telegramApp');
  const router = useRouter();
  const { refresh } = useAuth();
  const started = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const initData = new URLSearchParams(window.location.hash.slice(1)).get('tgWebAppData');
    // Keep the signed data out of the address bar and history
    window.history.replaceState(null, '', window.location.pathname);
    if (!initData) {
      setError('TELEGRAM_DATA_INVALID');
      return;
    }
    startTelegramSession(initData)
      .then(async (result) => {
        if (result.mfaRequired) {
          setError('TELEGRAM_STAFF');
          return;
        }
        await refresh();
        router.replace('/practice');
      })
      .catch((err: unknown) => {
        setError(err instanceof AuthApiError && err.code ? err.code : 'FAILED');
      });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const known = ['TELEGRAM_DATA_INVALID', 'TELEGRAM_NOT_LINKED', 'TELEGRAM_STAFF'];
  return (
    <main style={{ maxWidth: 480, margin: '0 auto', padding: '2.5rem 1.25rem', textAlign: 'center' }}>
      <Send aria-hidden="true" size={36} style={{ color: 'var(--accent)' }} />
      <h1 style={{ fontSize: '1.4rem', fontWeight: 800, margin: '0.75rem 0 0.5rem' }}>{t('title')}</h1>
      {error ? (
        <div role="alert">
          <p style={{ margin: '0 0 1rem' }}>{t(`error.${known.includes(error) ? error : 'FAILED'}`)}</p>
          <Link href="/login" className="btn-primary">{t('signInOnWeb')}</Link>
        </div>
      ) : (
        <p role="status" style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
          <Loader2 className="animate-spin" aria-hidden="true" size={18} /> {t('signingIn')}
        </p>
      )}
    </main>
  );
}
