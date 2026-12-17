'use client';
import React from 'react';
import { useTranslations } from 'next-intl';

interface State { hasError: boolean; error?: Error; }

/**
 * ErrorBoundary — catches React render errors and shows a recovery UI
 * instead of a full white screen crash.
 */
export class ErrorBoundary extends React.Component<
  { children: React.ReactNode; fallback?: React.ReactNode },
  State
> {
  constructor(props: any) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    // In production you'd send this to Sentry:
    // Sentry.captureException(error, { extra: info });
    console.error('[ErrorBoundary]', error, info);
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;

      return (
        <ErrorFallback
          message={this.state.error?.message}
          onReload={() => { this.setState({ hasError: false }); window.location.reload(); }}
        />
      );
    }
    return this.props.children;
  }
}

function ErrorFallback({ message, onReload }: { message?: string; onReload: () => void }) {
  const t = useTranslations('errors');
  return (
    <div role="alert" style={{
      minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: '2rem', flexDirection: 'column', textAlign: 'center', gap: '1.5rem',
    }}>
      <div aria-hidden="true" style={{ fontSize: '3rem' }}>😵</div>
      <h2 style={{ fontFamily: 'Outfit, sans-serif', fontWeight: 700, fontSize: '1.5rem', color: 'var(--text-primary)' }}>
        {t('title')}
      </h2>
      <p style={{ color: 'var(--text-secondary)', maxWidth: 400 }}>
        {t('body')}
        {message && process.env.NODE_ENV !== 'production' && (
          <code style={{
            display: 'block', marginTop: '0.75rem', fontSize: '0.75rem',
            background: 'rgba(255,255,255,0.05)', padding: '0.5rem 1rem',
            borderRadius: 8, color: 'var(--error)',
          }}>
            {message}
          </code>
        )}
      </p>
      <button className="btn-primary" onClick={onReload} style={{ padding: '0.75rem 2rem' }}>
        {t('reload')}
      </button>
    </div>
  );
}
