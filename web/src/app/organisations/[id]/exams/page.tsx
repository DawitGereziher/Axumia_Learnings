'use client';

// Mock exam results of an organisation's learners, for its owners and admins (phase C).

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';

interface Results {
  blueprints: { slug: string; title: string }[];
  learners: { user_id: string; name: string | null; mocks: number; best: Record<string, number>; last: Record<string, number> }[];
}

const cell: React.CSSProperties = { padding: '0.45rem 0.6rem', borderBottom: '1px solid var(--card-border)', textAlign: 'start' };

export default function OrgExamResultsPage() {
  const t = useTranslations('exams');
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const { user, isLoading: authLoading } = useAuth();
  const [data, setData] = useState<Results | null>(null);
  const [failed, setFailed] = useState<false | 'denied' | 'error'>(false);

  useEffect(() => {
    if (!authLoading && !user) router.push(`/login?redirect=${encodeURIComponent(`/organisations/${id}/exams`)}`);
  }, [authLoading, user, router, id]);

  useEffect(() => {
    if (!user) return;
    authFetch(`/api/exams/org/${id}/results`)
      .then((r) => {
        if (r.status === 403) { setFailed('denied'); return null; }
        return r.ok ? r.json() : Promise.reject(r);
      })
      .then((d) => { if (d) setData(d); })
      .catch(() => setFailed('error'));
  }, [user, id]);

  if (authLoading || (!data && !failed)) return <PageTemplate><LoadingState /></PageTemplate>;
  if (failed === 'denied') {
    return <PageTemplate><p style={{ maxWidth: 700, margin: '3rem auto', padding: '0 1rem' }}>{t('orgDenied')}</p></PageTemplate>;
  }
  if (failed || !data) return <PageTemplate><ErrorState /></PageTemplate>;

  return (
    <PageTemplate>
      <div style={{ maxWidth: 1000, margin: '0 auto', padding: '2rem 1rem' }}>
        <Link href={`/organisations/${id}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)', textDecoration: 'none', marginBottom: '1rem' }}>
          <ArrowLeft aria-hidden="true" size={16} /> {t('orgBack')}
        </Link>
        <h1 style={{ fontSize: '1.6rem', margin: '0 0 0.5rem' }}>{t('orgTitle')}</h1>
        <p style={{ color: 'var(--text-secondary)', margin: '0 0 1rem' }}>{t('orgIntro')}</p>
        <div style={{ overflowX: 'auto', background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 12 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
            <caption className="sr-only">{t('orgTitle')}</caption>
            <thead>
              <tr>
                <th scope="col" style={cell}>{t('orgLearner')}</th>
                <th scope="col" style={cell}>{t('orgMocks')}</th>
                {data.blueprints.map((b) => <th key={b.slug} scope="col" style={cell}>{b.title}</th>)}
              </tr>
            </thead>
            <tbody>
              {data.learners.map((l) => (
                <tr key={l.user_id}>
                  <th scope="row" style={cell}>{l.name || t('orgUnnamed')}</th>
                  <td style={cell}>{l.mocks}</td>
                  {data.blueprints.map((b) => (
                    <td key={b.slug} style={cell}>
                      {l.last[b.slug] !== undefined
                        ? t('orgCell', { last: Math.round(l.last[b.slug]), best: Math.round(l.best[b.slug]) })
                        : '–'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </PageTemplate>
  );
}
