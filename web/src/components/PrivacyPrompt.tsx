'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useAuth } from '@/context/AuthContext';
import { privacyApi, type PrivacyStatus } from '@/lib/api';

const HIDDEN_ON = ['/account/privacy', '/settings', '/guardian-consent', '/privacy', '/terms', '/cookies', '/accessibility', '/login', '/register'];

/**
 * A short notice for signed-in people whose account still needs a date of birth, acceptance of
 * the current terms, or a guardian's approval (phase 7). The API enforces the same rule.
 */
export default function PrivacyPrompt() {
  const { user } = useAuth();
  const pathname = usePathname() || '/';
  const t = useTranslations('privacy');
  const [status, setStatus] = useState<PrivacyStatus | null>(null);

  useEffect(() => {
    if (!user || user.role === 'admin') {
      setStatus(null);
      return;
    }
    let live = true;
    privacyApi.status().then((s) => { if (live) setStatus(s); }).catch(() => undefined);
    return () => { live = false; };
  }, [user, pathname]);

  if (!status || HIDDEN_ON.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return null;
  const needsDetails = status.needs_age || status.needs_terms;
  if (!needsDetails && !status.needs_guardian) return null;

  return (
    <aside
      aria-labelledby="privacy-prompt-title"
      style={{
        position: 'fixed', insetInline: '1rem', bottom: '1rem', zIndex: 60, maxWidth: 520, marginInline: 'auto',
        background: 'var(--card-bg, var(--bg-primary))', border: '1px solid var(--card-border)', borderRadius: 14,
        padding: '1rem 1.15rem', boxShadow: '0 12px 32px rgba(0,0,0,0.18)', display: 'flex', flexDirection: 'column', gap: '0.5rem',
      }}
    >
      <p id="privacy-prompt-title" style={{ margin: 0, fontWeight: 800, color: 'var(--text-primary)' }}>{t('promptTitle')}</p>
      <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.88rem', lineHeight: 1.5 }}>
        {needsDetails ? t('promptBody') : t('promptGuardianBody')}
      </p>
      <div>
        <Link href="/account/privacy" className="btn-primary" style={{ display: 'inline-block', textDecoration: 'none' }}>
          {t('promptAction')}
        </Link>
      </div>
    </aside>
  );
}
