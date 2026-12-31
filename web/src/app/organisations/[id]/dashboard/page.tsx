'use client';

// The first page an organisation's managers see: seats, activity, progress and who has stalled (phase G).

import React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import { useOrgData } from '@/components/organisations/useOrgData';

interface Dash {
  organisation: string;
  kind: 'company' | 'school';
  seats: { limit: number; members: number };
  assignments: number;
  completed: number;
  average_progress: number;
  active_last_7_days: number;
  courses: { course_id: string; course: string | null; assigned: number; completed: number; average_progress: number }[];
  stalled: { user_id: string; name: string | null; course: string | null; progress_pct: number; last_active_at: string | null }[];
  skills: { members_practising: number; mastered_total: number; average_mastered: number } | null;
}

const card: React.CSSProperties = { background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 12, padding: '1rem' };
const cell: React.CSSProperties = { padding: '0.45rem 0.6rem', borderBottom: '1px solid var(--card-border)', textAlign: 'start' };

export default function OrgDashboardPage() {
  const t = useTranslations('orgEnterprise');
  const f = useFormatter();
  const { id } = useParams<{ id: string }>();
  const { data, failed, loading } = useOrgData<Dash>(`/api/organisations/${id}/dashboard`, `/organisations/${id}/dashboard`);

  if (loading) return <PageTemplate><LoadingState /></PageTemplate>;
  if (failed === 'denied') return <PageTemplate><p style={{ maxWidth: 700, margin: '3rem auto', padding: '0 1rem' }}>{t('denied')}</p></PageTemplate>;
  if (failed || !data) return <PageTemplate><ErrorState /></PageTemplate>;

  const stat = (label: string, value: string) => (
    <div style={card}>
      <div style={{ fontSize: '1.6rem', fontWeight: 800 }}>{value}</div>
      <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>{label}</div>
    </div>
  );

  return (
    <PageTemplate>
      <div style={{ maxWidth: 1000, margin: '0 auto', padding: '2rem 1rem', display: 'grid', gap: '1rem' }}>
        <Link href={`/organisations/${id}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)', textDecoration: 'none' }}>
          <ArrowLeft aria-hidden="true" size={16} /> {t('back')}
        </Link>
        <h1 style={{ fontSize: '1.6rem', margin: 0 }}>{t('dashTitle', { org: data.organisation })}</h1>
        <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
          {stat(t('seatsUsed'), `${data.seats.members} / ${data.seats.limit}`)}
          {stat(t('activeWeek'), String(data.active_last_7_days))}
          {stat(t('avgProgress'), `${data.average_progress}%`)}
          {stat(t('completions'), `${data.completed} / ${data.assignments}`)}
          {data.skills && stat(t('avgMastered'), String(data.skills.average_mastered))}
        </div>
        {data.kind === 'school' && (
          <p style={{ margin: 0 }}><Link href={`/organisations/${id}/exams`} style={{ fontWeight: 700 }}>{t('examReadiness')}</Link></p>
        )}
        <section style={card} aria-labelledby="dash-courses">
          <h2 id="dash-courses" style={{ margin: '0 0 0.5rem', fontSize: '1.05rem' }}>{t('coursesTitle')}</h2>
          {data.courses.length === 0 ? <p style={{ margin: 0 }}>{t('noCourses')}</p> : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
                <thead><tr><th style={cell}>{t('course')}</th><th style={cell}>{t('assigned')}</th><th style={cell}>{t('completedCol')}</th><th style={cell}>{t('avgProgress')}</th></tr></thead>
                <tbody>
                  {data.courses.map((c) => (
                    <tr key={c.course_id}><td style={cell}>{c.course}</td><td style={cell}>{c.assigned}</td><td style={cell}>{c.completed}</td><td style={cell}>{c.average_progress}%</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <section style={card} aria-labelledby="dash-stalled">
          <h2 id="dash-stalled" style={{ margin: '0 0 0.25rem', fontSize: '1.05rem' }}>{t('stalledTitle')}</h2>
          <p style={{ margin: '0 0 0.5rem', color: 'var(--text-secondary)', fontSize: '0.88rem' }}>{t('stalledIntro')}</p>
          {data.stalled.length === 0 ? <p style={{ margin: 0 }}>{t('noStalled')}</p> : (
            <ul style={{ margin: 0, paddingInlineStart: '1.2rem', display: 'grid', gap: 4 }}>
              {data.stalled.map((s) => (
                <li key={`${s.user_id}-${s.course}`}>
                  {t('stalledLine', {
                    name: s.name ?? t('unnamed'),
                    course: s.course ?? '',
                    progress: s.progress_pct,
                    last: s.last_active_at ? f.dateTime(new Date(s.last_active_at), { dateStyle: 'medium' }) : t('never'),
                  })}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </PageTemplate>
  );
}
