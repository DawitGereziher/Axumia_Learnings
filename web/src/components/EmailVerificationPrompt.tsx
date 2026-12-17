'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useAuth } from '@/context/AuthContext';
import { EMAIL_NOT_VERIFIED_EVENT } from '@/lib/auth';

/**
 * Shown when an API call answers 403 EMAIL_NOT_VERIFIED (S-01): checkout, bookings, help requests,
 * reviews, course creation and Q&A need a confirmed email address. Links to the code step.
 */
export default function EmailVerificationPrompt() {
  const t = useTranslations('pages.verifyEmail');
  const { user } = useAuth();
  const pathname = usePathname() || '/';
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(EMAIL_NOT_VERIFIED_EVENT, show);
    return () => window.removeEventListener(EMAIL_NOT_VERIFIED_EVENT, show);
  }, []);

  if (!open || pathname === '/verify-email' || user?.isEmailVerified) return null;

  return (
    <aside
      role="alert"
      aria-labelledby="email-verify-prompt-title"
      style={{
        position: 'fixed', insetInline: '1rem', bottom: '1rem', zIndex: 61, maxWidth: 520, marginInline: 'auto',
        background: 'var(--card-bg, var(--bg-primary))', border: '1px solid var(--card-border)', borderRadius: 14,
        padding: '1rem 1.15rem', boxShadow: '0 12px 32px rgba(0,0,0,0.18)', display: 'flex', flexDirection: 'column', gap: '0.5rem',
      }}
    >
      <p id="email-verify-prompt-title" style={{ margin: 0, fontWeight: 800, color: 'var(--text-primary)' }}>{t('promptTitle')}</p>
      <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.88rem', lineHeight: 1.5 }}>{t('promptBody')}</p>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        <Link
          href={`/verify-email?redirect=${encodeURIComponent(pathname)}`}
          className="btn-primary"
          style={{ display: 'inline-block', textDecoration: 'none' }}
          onClick={() => setOpen(false)}
        >
          {t('promptAction')}
        </Link>
        <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>{t('promptDismiss')}</button>
      </div>
    </aside>
  );
}
