'use client';

// A cohort for its members: this week's plan, live classes, my study group, peer-reviewed work
// and group challenges (phase E, docs/COHORTS.md).

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Video } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';

interface Overview {
  id: string;
  name: string;
  status: string;
  role: string;
  course: { id: string; title: string };
  week: number;
  join_code?: string;
  schedule: { week: number; title: string; done: number; total: number }[];
  classes: { id: string; title: string; starts_at: string; duration_min: number; joinable: boolean; ended: boolean; recording_url: string | null }[];
  group: { id: string; name: string; size: number } | null;
  assignments: { id: string; title: string; due_at: string; submitted: boolean; reviews_done: number; reviews_expected: number }[];
  challenges: { id: string; title: string; goal: string; target: number; ends_at: string; open: boolean; groups: { group_id: string; name: string; progress: number; done: boolean; mine: boolean }[] }[];
}

const card: React.CSSProperties = {
  background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.25rem', marginBottom: '1rem',
};

export default function CohortPage() {
  const t = useTranslations('cohorts');
  const format = useFormatter();
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const { user, isLoading: authLoading } = useAuth();
  const [o, setO] = useState<Overview | null>(null);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!authLoading && !user) router.push(`/login?redirect=${encodeURIComponent(`/cohorts/${id}`)}`);
  }, [authLoading, user, router, id]);

  const load = useCallback(() => {
    authFetch(`/api/cohorts/${id}`).then((r) => (r.ok ? r.json() : Promise.reject(r))).then(setO).catch(() => setFailed(true));
  }, [id]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads this page's data from the API
  useEffect(() => { if (user) load(); }, [user, load]);

  const joinClass = async (classId: string) => {
    setNotice('');
    const res = await authFetch(`/api/cohorts/classes/${classId}/join`, { method: 'POST' });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { setNotice(typeof body?.message === 'string' ? body.message : t('failed')); return; }
    window.open(body.meeting_link, '_blank', 'noopener,noreferrer');
  };

  const leave = async () => {
    if (!window.confirm(t('leaveConfirm'))) return;
    const res = await authFetch(`/api/cohorts/${id}/leave`, { method: 'POST' });
    if (res.ok) router.push('/cohorts');
  };

  if (authLoading || (!o && !failed)) return <PageTemplate><LoadingState /></PageTemplate>;
  if (failed || !o) return <PageTemplate><ErrorState /></PageTemplate>;

  const when = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <PageTemplate>
      <div style={{ maxWidth: 900, margin: '0 auto', padding: '2rem 1rem' }}>
        <Link href="/cohorts" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)', textDecoration: 'none', marginBottom: '1rem' }}>
          <ArrowLeft aria-hidden="true" size={16} /> {t('title')}
        </Link>
        <h1 style={{ fontSize: '1.6rem', margin: '0 0 0.25rem' }}>{o.name}</h1>
        <p style={{ color: 'var(--text-secondary)', margin: '0 0 1rem' }}>
          {o.course.title} · {o.week > 0 ? t('weekNow', { week: o.week }) : t('notStarted')}
          {o.join_code ? ` · ${t('code', { code: o.join_code })}` : ''}
        </p>
        {notice && <p role="status" style={{ color: 'var(--warning)' }}>{notice}</p>}

        {o.schedule.length > 0 && (
          <section style={card} aria-labelledby="c-plan">
            <h2 id="c-plan" style={{ margin: '0 0 0.5rem', fontSize: '1.1rem' }}>{t('planTitle')}</h2>
            <ol style={{ margin: 0, paddingInlineStart: '1.2rem', display: 'grid', gap: 4 }}>
              {o.schedule.map((w) => (
                <li key={w.week} style={{ fontWeight: w.week === o.week ? 700 : 400 }}>
                  {t('weekLine', { week: w.week, title: w.title })}{' '}
                  {w.total > 0 && <span style={{ color: w.done === w.total ? 'var(--success)' : 'var(--text-secondary)' }}>{t('lessonsDone', { done: w.done, total: w.total })}</span>}
                </li>
              ))}
            </ol>
            <p style={{ margin: '0.75rem 0 0' }}><Link href={`/courses/${o.course.id}/learn`}>{t('openCourse')}</Link></p>
          </section>
        )}

        <section style={card} aria-labelledby="c-classes">
          <h2 id="c-classes" style={{ margin: '0 0 0.5rem', fontSize: '1.1rem' }}>{t('classesTitle')}</h2>
          {o.classes.length === 0 ? <p style={{ margin: 0, color: 'var(--text-secondary)' }}>{t('noClasses')}</p> : (
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.6rem' }}>
              {o.classes.map((k) => (
                <li key={k.id} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <Video aria-hidden="true" size={16} />
                  <span style={{ flex: 1 }}><strong>{k.title}</strong> · {when(k.starts_at)} · {t('minutes', { minutes: k.duration_min })}</span>
                  {k.joinable && <button type="button" className="btn-primary" onClick={() => joinClass(k.id)}>{t('joinClass')}</button>}
                  {!k.joinable && !k.ended && <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('linkOpensSoon')}</span>}
                  {k.ended && k.recording_url && <a href={k.recording_url} target="_blank" rel="noopener noreferrer">{t('recording')}</a>}
                </li>
              ))}
            </ul>
          )}
        </section>

        {o.group && (
          <section style={card} aria-labelledby="c-group">
            <h2 id="c-group" style={{ margin: '0 0 0.5rem', fontSize: '1.1rem' }}>{t('groupTitle')}</h2>
            <p style={{ margin: 0 }}>
              <Link href={`/cohorts/groups/${o.group.id}`} style={{ fontWeight: 700 }}>{o.group.name}</Link>{' '}
              {t('groupSize', { count: o.group.size })}
            </p>
          </section>
        )}

        {o.assignments.length > 0 && (
          <section style={card} aria-labelledby="c-work">
            <h2 id="c-work" style={{ margin: '0 0 0.5rem', fontSize: '1.1rem' }}>{t('workTitle')}</h2>
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.5rem' }}>
              {o.assignments.map((a) => (
                <li key={a.id}>
                  <Link href={`/cohorts/assignments/${a.id}`} style={{ fontWeight: 700 }}>{a.title}</Link>{' '}
                  <span style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                    {t('due', { when: when(a.due_at) })} · {a.submitted ? t('handedIn') : t('notHandedIn')} · {t('reviewsDone', { done: a.reviews_done, expected: a.reviews_expected })}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {o.challenges.length > 0 && (
          <section style={card} aria-labelledby="c-challenges">
            <h2 id="c-challenges" style={{ margin: '0 0 0.5rem', fontSize: '1.1rem' }}>{t('challengesTitle')}</h2>
            {o.challenges.map((c) => (
              <div key={c.id} style={{ marginBottom: '0.75rem' }}>
                <p style={{ margin: '0 0 0.25rem', fontWeight: 700 }}>{c.title}</p>
                <p style={{ margin: '0 0 0.4rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                  {t(`goal.${c.goal === 'lessons_completed' ? 'lessons_completed' : 'practice_answers'}`, { target: c.target })} · {t('ends', { when: when(c.ends_at) })}
                </p>
                <ol style={{ margin: 0, paddingInlineStart: '1.2rem', display: 'grid', gap: 2 }}>
                  {c.groups.map((g) => (
                    <li key={g.group_id} style={{ fontWeight: g.mine ? 700 : 400 }}>
                      {g.name}: {t('progress', { progress: g.progress, target: c.target })}{g.done ? ` · ${t('reached')}` : ''}{g.mine ? ` (${t('yourGroup')})` : ''}
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </section>
        )}

        {o.role === 'learner' && (
          <button type="button" className="btn-ghost" onClick={leave}>{t('leave')}</button>
        )}
      </div>
    </PageTemplate>
  );
}
