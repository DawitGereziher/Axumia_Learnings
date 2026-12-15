'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import Navbar from '@/components/Navbar';
import { privacyApi, type GuardianRequestView } from '@/lib/api';

const text: React.CSSProperties = { color: 'var(--text-secondary)', fontSize: '0.95rem', lineHeight: 1.6, margin: 0 };

function GuardianConsent() {
  const t = useTranslations('privacy');
  const token = useSearchParams().get('token') || '';
  const [request, setRequest] = useState<GuardianRequestView | null>(null);
  const [state, setState] = useState<'loading' | 'invalid' | 'ready' | 'approved' | 'refused'>('loading');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) {
      setState('invalid');
      return;
    }
    privacyApi.describeGuardian(token)
      .then((r) => { setRequest(r); setState('ready'); })
      .catch(() => setState('invalid'));
  }, [token]);

  const decide = async (decision: 'approve' | 'refuse') => {
    setBusy(true);
    setError('');
    try {
      await privacyApi.decideGuardian(token, decision);
      setState(decision === 'approve' ? 'approved' : 'refused');
    } catch (err) {
      setError((err as Error).message || t('genericError'));
    } finally {
      setBusy(false);
    }
  };

  let content: React.ReactNode;
  if (state === 'loading') content = <p role="status" style={text}>{t('guardianPageLoading')}</p>;
  else if (state === 'invalid' || !request) content = <p role="alert" style={text}>{t('guardianPageInvalid')}</p>;
  else if (state === 'approved') content = <p role="status" style={text}>{t('guardianApprovedDone')}</p>;
  else if (state === 'refused') content = <p role="status" style={text}>{t('guardianRefusedDone')}</p>;
  else if (request.status === 'expired') content = <p role="alert" style={text}>{t('guardianPageExpired')}</p>;
  else if (request.status !== 'pending') content = <p role="status" style={text}>{t('guardianPageDone')}</p>;
  else {
    content = (
      <>
        <p style={text}>
          {t('guardianPageBody', {
            name: request.learner_first_name || t('guardianPageNoName'),
            consentAge: request.consent_age,
          })}
        </p>
        <p style={text}>
          {t.rich('guardianPagePrivacy', {
            privacy: (c) => <Link href="/privacy" style={{ color: 'var(--accent-text)', textDecoration: 'underline' }}>{c}</Link>,
          })}
        </p>
        {error && <p role="alert" style={{ ...text, color: 'var(--error)' }}>{error}</p>}
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void decide('approve')}>{t('guardianApprove')}</button>
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => void decide('refuse')}>{t('guardianRefuse')}</button>
        </div>
      </>
    );
  }

  return (
    <div style={{ maxWidth: 620, margin: '0 auto', padding: '6rem 1.25rem 3rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <h1 style={{ fontFamily: 'Outfit, sans-serif', fontWeight: 800, fontSize: '1.7rem', color: 'var(--text-primary)', margin: 0 }}>
        {t('guardianPageTitle')}
      </h1>
      {content}
    </div>
  );
}

/** The page a parent or guardian opens from the emailed link (phase 7). No sign-in needed. */
export default function GuardianConsentPage() {
  return (
    <main id="main-content" tabIndex={-1} style={{ minHeight: '100vh', background: 'var(--bg-primary)' }}>
      <Navbar />
      <Suspense fallback={null}>
        <GuardianConsent />
      </Suspense>
    </main>
  );
}
