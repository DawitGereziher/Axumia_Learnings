'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Loader2, MailX } from 'lucide-react';
import PageTemplate from '@/components/PageTemplate';
import { NOTIFICATION_CATEGORIES, unsubscribeFromEmail, type NotificationCategory } from '@/lib/notifications';

type State = 'idle' | 'busy' | 'done' | 'invalid' | 'error';

/**
 * The "stop emails about …" link in a notification email opens this page. It works without
 * signing in, and unsubscribes only when the person presses the button, so a mail scanner that
 * opens the link does not change anything. (Mail apps' own one-click button posts to the API.)
 */
function Unsubscribe() {
  const t = useTranslations('notificationSettings');
  const token = useSearchParams().get('token') ?? '';
  const [state, setState] = useState<State>(token ? 'idle' : 'invalid');
  const [category, setCategory] = useState<NotificationCategory | null>(null);

  const unsubscribe = async () => {
    setState('busy');
    const result = await unsubscribeFromEmail(token);
    if (result === 'invalid' || result === 'error') {
      setState(result);
      return;
    }
    setCategory(NOTIFICATION_CATEGORIES.includes(result.category) ? result.category : null);
    setState('done');
  };

  return (
    <div style={{ maxWidth: 560, margin: '3rem auto', textAlign: 'center' }}>
      <MailX size={40} aria-hidden="true" style={{ color: 'var(--accent-text)', marginBottom: '1rem' }} />
      <h1 style={{ fontSize: '1.6rem', fontWeight: 800, marginBottom: '0.75rem', color: 'var(--text-primary)' }}>
        {t('unsubscribeTitle')}
      </h1>
      <div aria-live="polite">
        {state === 'done' && (
          <p style={{ color: 'var(--text-secondary)' }}>
            {category
              ? t('unsubscribeDone', { kind: t(`category.${category}.name`) })
              : t('unsubscribeDoneGeneric')}
          </p>
        )}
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
        <Link href="/notifications/settings" style={{ color: 'var(--accent-text)' }}>{t('chooseOthers')}</Link>
      </p>
    </div>
  );
}

export default function NotificationUnsubscribePage() {
  return (
    <PageTemplate>
      <Suspense fallback={null}>
        <Unsubscribe />
      </Suspense>
    </PageTemplate>
  );
}
