'use client';

import React from 'react';
import { AlertTriangle, Inbox, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';

/**
 * The three states every list or page has besides its content (checklist part 10). Use these
 * so that every screen loads, says "nothing here yet" and reports errors the same way.
 */

export function LoadingState({ label }: { label?: string }) {
  const t = useTranslations('ui.states');
  return (
    <div className="ui-state" role="status" aria-live="polite">
      <Loader2 className="animate-spin ui-state-icon" size={28} aria-hidden="true" />
      <span className="sr-only">{label ?? t('loading')}</span>
    </div>
  );
}

export function EmptyState({
  title,
  body,
  icon,
  action,
}: {
  title: string;
  body?: string;
  icon?: React.ReactNode;
  /** A link or button that gets the person started */
  action?: React.ReactNode;
}) {
  return (
    <div className="ui-state">
      <span className="ui-state-icon" aria-hidden="true">{icon ?? <Inbox size={36} />}</span>
      <p className="ui-state-title">{title}</p>
      {body && <p className="ui-state-body">{body}</p>}
      {action}
    </div>
  );
}

export function ErrorState({
  title,
  body,
  onRetry,
}: {
  title?: string;
  body?: string;
  onRetry?: () => void;
}) {
  const t = useTranslations('ui.states');
  return (
    <div className="ui-state ui-state-error" role="alert">
      <AlertTriangle className="ui-state-icon" size={32} aria-hidden="true" style={{ color: 'var(--error)' }} />
      <p className="ui-state-title">{title ?? t('errorTitle')}</p>
      <p className="ui-state-body">{body ?? t('errorBody')}</p>
      {onRetry && (
        <button type="button" className="btn-ghost" onClick={onRetry} style={{ padding: '0.55rem 1.2rem', borderRadius: 999 }}>
          {t('retry')}
        </button>
      )}
    </div>
  );
}
