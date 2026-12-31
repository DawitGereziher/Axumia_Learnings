'use client';

// The learner's certificates in one place (checklist part 20): download, share the
// verification link, add to LinkedIn, or download the signed credential.

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Award, Download, Link2, ShieldCheck, ShieldAlert, FileJson, ExternalLink } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';
import type { Certificate } from '@/lib/api';

async function saveFile(path: string, filename: string) {
  const res = await authFetch(path);
  if (!res.ok) throw new Error(String(res.status));
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(a.href);
}

export default function CertificatesPage() {
  const t = useTranslations('pages.certificates');
  const format = useFormatter();
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const [certs, setCerts] = useState<Certificate[] | null>(null);
  const [error, setError] = useState(false);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) router.push('/login?redirect=%2Fcertificates');
  }, [authLoading, user, router]);

  const load = () => {
    setError(false);
    authFetch('/api/certificates')
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then((d) => setCerts(Array.isArray(d) ? d : []))
      .catch(() => setError(true));
  };
  useEffect(() => { if (user) load(); }, [user]);

  const act = async (key: string, fn: () => Promise<void>, done?: string) => {
    setBusy(key);
    setNotice('');
    try {
      await fn();
      if (done) setNotice(done);
    } catch {
      setNotice(t('actionFailed'));
    } finally {
      setBusy(null);
    }
  };

  const button: React.CSSProperties = {
    display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.82rem', padding: '0.45rem 0.8rem',
  };

  return (
    <PageTemplate>
      <div style={{ maxWidth: 880, margin: '0 auto', padding: '2rem 1rem 3rem' }}>
        <h1 style={{ fontSize: 'clamp(1.5rem, 3vw, 2rem)', fontWeight: 800, margin: '0 0 0.25rem', display: 'flex', alignItems: 'center', gap: 10 }}>
          <Award aria-hidden="true" size={26} /> {t('title')}
        </h1>
        <p style={{ color: 'var(--text-secondary)', margin: '0 0 1.5rem' }}>{t('intro')}</p>

        <p role="status" aria-live="polite" style={{ minHeight: '1.25rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{notice}</p>

        {error ? (
          <ErrorState body={t('loadFailed')} onRetry={load} />
        ) : certs === null ? (
          <LoadingState />
        ) : certs.length === 0 ? (
          <EmptyState
            title={t('emptyTitle')}
            body={t('emptyBody')}
            icon={<Award size={36} />}
            action={<Link href="/my-courses" className="btn-primary">{t('goToCourses')}</Link>}
          />
        ) : (
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {certs.map((c) => {
              const revoked = c.status === 'revoked';
              const verifyPath = `/verify/certificate/${encodeURIComponent(c.certificate_number)}`;
              return (
                <li key={c.id} style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.25rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap', alignItems: 'flex-start' }}>
                    <div style={{ minWidth: 0 }}>
                      <h2 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0 }}>{c.course_title ?? t('untitledCourse')}</h2>
                      <p style={{ margin: '0.25rem 0 0', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                        {t('issued', { date: format.dateTime(new Date(c.issued_at), { dateStyle: 'long' }) })}
                        {' · '}
                        <span style={{ fontFamily: 'ui-monospace, monospace' }}>{c.certificate_number}</span>
                      </p>
                    </div>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.8rem', fontWeight: 700, color: revoked ? 'var(--error)' : 'var(--success)' }}>
                      {revoked ? <ShieldAlert aria-hidden="true" size={16} /> : <ShieldCheck aria-hidden="true" size={16} />}
                      {revoked ? t('revoked') : t('valid')}
                    </span>
                  </div>
                  {revoked && c.revocation_reason && (
                    <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', margin: '0.5rem 0 0' }}>{t('revokedBecause', { reason: c.revocation_reason })}</p>
                  )}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginTop: '1rem' }}>
                    <button
                      type="button" className="btn-primary" style={button}
                      disabled={busy === `pdf-${c.id}`}
                      onClick={() => act(`pdf-${c.id}`, () => saveFile(c.download_url, `${c.certificate_number}.pdf`))}
                    >
                      <Download aria-hidden="true" size={15} /> {busy === `pdf-${c.id}` ? t('preparing') : t('downloadPdf')}
                    </button>
                    <Link href={verifyPath} className="btn-secondary" style={button}>
                      <ExternalLink aria-hidden="true" size={15} /> {t('openVerification')}
                    </Link>
                    {!revoked && (
                      <button
                        type="button" className="btn-secondary" style={button}
                        onClick={() => act(`copy-${c.id}`, () => navigator.clipboard.writeText(c.verification_url), t('copied'))}
                      >
                        <Link2 aria-hidden="true" size={15} /> {t('copyLink')}
                      </button>
                    )}
                    {c.linkedin_url && (
                      <a href={c.linkedin_url} target="_blank" rel="noopener noreferrer" className="btn-secondary" style={button}>
                        {t('addToLinkedIn')}<span className="sr-only"> {t('opensNewTab')}</span>
                      </a>
                    )}
                    {c.credential_url && (
                      <button
                        type="button" className="btn-ghost" style={button}
                        onClick={() => act(`cred-${c.id}`, () => saveFile(`${c.credential_url}?format=json`, `${c.certificate_number}.credential.json`))}
                        title={t('credentialHelp')}
                      >
                        <FileJson aria-hidden="true" size={15} /> {t('downloadCredential')}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </PageTemplate>
  );
}
