'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Navbar from '@/components/Navbar';
import PrivacyPanel from '@/components/settings/PrivacyPanel';
import { useAuth } from '@/context/AuthContext';
import { useTranslations } from 'next-intl';

/** Privacy settings on their own page, linked from the footer and the first-use prompt. */
export default function AccountPrivacyPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const t = useTranslations('privacy');

  useEffect(() => {
    if (!loading && !user) router.replace('/login?redirect=%2Faccount%2Fprivacy');
  }, [user, loading, router]);

  return (
    <main id="main-content" tabIndex={-1} style={{ minHeight: '100vh', background: 'var(--bg-primary)' }}>
      <Navbar />
      <div style={{ maxWidth: 720, margin: '0 auto', padding: '6rem 1.25rem 3rem' }}>
        {user ? <PrivacyPanel /> : <p role="status" style={{ color: 'var(--text-secondary)' }}>{t('loading')}</p>}
      </div>
    </main>
  );
}
