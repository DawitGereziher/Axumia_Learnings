'use client';

// Every course at a glance with a link to its detail (checklist part 29).

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { BarChart3 } from 'lucide-react';
import PageTemplate from '@/components/PageTemplate';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';

interface CourseRow {
  id: string;
  title: string;
  status: string;
  totalEnrollments: number;
  enrolledThisMonth: number;
  completionRate: number;
  avgRating: number;
}

const th: React.CSSProperties = { textAlign: 'end', padding: '0.5rem', borderBottom: '1px solid var(--card-border)', fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 };
const td: React.CSSProperties = { textAlign: 'end', padding: '0.5rem', borderBottom: '1px solid var(--card-border)' };

export default function InstructorAnalyticsPage() {
  const t = useTranslations('courseAnalytics');
  const format = useFormatter();
  const router = useRouter();
  const { user, isLoading } = useAuth();
  const [rows, setRows] = useState<CourseRow[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!isLoading && !user) router.push('/login?redirect=%2Finstructor%2Fanalytics');
  }, [isLoading, user, router]);

  const load = () => {
    setError(false);
    authFetch('/api/courses/instructor/analytics')
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then((d) => setRows(Array.isArray(d?.courses) ? d.courses : []))
      .catch(() => setError(true));
  };
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (user) load(); }, [user]);

  return (
    <PageTemplate>
      <div style={{ maxWidth: 1000, margin: '0 auto', padding: '2rem 1rem 3rem' }}>
        <h1 style={{ fontSize: 'clamp(1.5rem, 3vw, 2rem)', fontWeight: 800, margin: '0 0 0.25rem', display: 'flex', alignItems: 'center', gap: 10 }}>
          <BarChart3 aria-hidden="true" size={26} /> {t('title')}
        </h1>
        <p style={{ margin: '0 0 1.5rem', color: 'var(--text-muted)' }}>
          {t('intro')} <Link href="/instructor/earnings">{t('earningsLink')}</Link>
        </p>
        {error ? (
          <ErrorState body={t('loadFailed')} onRetry={load} />
        ) : !rows ? (
          <LoadingState />
        ) : rows.length === 0 ? (
          <EmptyState title={t('noCourses')} action={<Link href="/instructor/courses/new" className="btn-primary">{t('createCourse')}</Link>} />
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem' }}>
              <thead>
                <tr>
                  <th scope="col" style={{ ...th, textAlign: 'start' }}>{t('course')}</th>
                  <th scope="col" style={th}>{t('enrolled')}</th>
                  <th scope="col" style={th}>{t('last30')}</th>
                  <th scope="col" style={th}>{t('completion')}</th>
                  <th scope="col" style={th}>{t('rating')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id}>
                    <th scope="row" style={{ ...td, textAlign: 'start', fontWeight: 600 }}>
                      <Link href={`/instructor/analytics/${c.id}`}>{c.title}</Link>
                      {c.status !== 'published' && <span style={{ marginInlineStart: 6, fontSize: '0.72rem', color: 'var(--text-muted)' }}>({t(`status.${c.status === 'archived' ? 'archived' : 'draft'}`)})</span>}
                    </th>
                    <td style={td}>{format.number(c.totalEnrollments)}</td>
                    <td style={td}>{format.number(c.enrolledThisMonth)}</td>
                    <td style={td}>{t('pct', { value: c.completionRate })}</td>
                    <td style={td}>{c.avgRating ? `★ ${c.avgRating}` : t('noRating')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </PageTemplate>
  );
}
