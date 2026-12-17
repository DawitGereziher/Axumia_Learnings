'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Loader2, MailX } from 'lucide-react';
import PageTemplate from '@/components/PageTemplate';
import { authFetch } from '@/lib/auth';

type State = 'idle' | 'busy' | 'done' | 'invalid' | 'error';

/**
 * The newsletter's unsubscribe link opens this page. It unsubscribes only when the person presses
 * the button, so a mail scanner that opens the link does not unsubscribe anyone.
 */
function Unsubscribe() {
  const t = useTranslations('newsletter');
  const token = useSearchParams().get('token') ?? '';
  const [state, setState] = useState<State>(token ? 'idle' : 'invalid');

  const unsubscribe = async () => {
    setState('busy');
    try {
      const res = await authFetch(`/api/newsletter/unsubscribe?token=${encodeURIComponent(token)}`, { method: 'POST' });
      if (res.ok) setState('done');
      else setState(res.status === 404 || res.status === 400 ? 'invalid' : 'error');
    } catch {
      setState('error');
    }
  };

  return (
    <div style={{ maxWidth: 560, margin: '3rem auto', textAlign: 'center' }}>
      <MailX size={40} aria-hidden="true" style={{ color: 'var(--accent-text)', marginBottom: '1rem' }} />
      <h1 style={{ fontSize: '1.6rem', fontWeight: 800, marginBottom: '0.75rem', color: 'var(--text-primary)' }}>
        {t('unsubscribeTitle')}
      </h1>
      <div aria-live="polite">
        {state === 'done' && <p style={{ color: 'var(--text-secondary)' }}>{t('unsubscribeDone')}</p>}
        {state === 'invalid' && <p role="alert" style={{ color: 'var(--error)' }}>{t('unsubscribeInvalid')}</p>}
        {state === 'error' && <p role="alert" style={{ color: 'var(--error)' }}>{t('unsubscribeError')}</p>}
      </div>
      {(state === 'idle' || state === 'busy' || state === 'error') && (
        <>
          {state !== 'error' && <p style={{ color: 'var(--text-secondary)', marginBottom: '1.5rem' }}>{t('unsubscribeIntro')}</p>}
          <button type="button" className="btn-primary" onClick={unsubscribe} disabled={state === 'busy'}
            style={{ padding: '0.75rem 1.5rem', borderRadius: 999, display: 'inline-flex', alignItems: 'center', gap: '0.5rem', marginTop: '1rem' }}>
            {state === 'busy' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : null}
            {state === 'busy' ? t('unsubscribing') : t('unsubscribeButton')}
          </button>
        </>
      )}
      <p style={{ marginTop: '2rem' }}>
        <Link href="/" style={{ color: 'var(--accent-text)' }}>{t('backHome')}</Link>
      </p>
    </div>
  );
}

export default function NewsletterUnsubscribePage() {
  return (
    <PageTemplate>
      <Suspense fallback={null}>
        <Unsubscribe />
      </Suspense>
    </PageTemplate>
  );
}
