'use client';

// One course for its instructor (checklist part 29): enrolments by month, completion, how far
// learners get lesson by lesson, quiz results and ratings. Each chart is one series and has
// its numbers beside it, so nothing depends on colour or hover alone.

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { ArrowLeft } from 'lucide-react';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';

interface Analytics {
  course: { id: string; title: string };
  enrolled: number;
  completed: number;
  completion_pct: number;
  active_last_30_days: number;
  months: { month: string; enrolled: number; completed: number }[];
  lessons: { position: number; lesson_id: string; title: string; content_type: string; started: number; completed: number; completed_pct: number }[];
  biggest_drop: { lesson_id: string; lost: number; share: number } | null;
  quizzes: { quiz_id: string; lesson_title: string; pass_score: number; attempts: number; learners: number; average_score: number | null; passed_pct: number | null; first_try_pass_pct: number | null }[];
  ratings: { average: number | null; count: number; by_stars: { stars: number; count: number }[] };
}

const card: React.CSSProperties = { background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.25rem' };
const th: React.CSSProperties = { textAlign: 'end', padding: '0.4rem', borderBottom: '1px solid var(--card-border)', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 };
const td: React.CSSProperties = { textAlign: 'end', padding: '0.4rem', borderBottom: '1px solid var(--card-border)' };

/** A horizontal bar with its value written beside it. */
function Bar({ pct, label }: { pct: number; label: string }) {
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <span aria-hidden="true" style={{ flex: 1, height: 10, background: 'var(--bg-secondary)', borderRadius: 4, overflow: 'hidden', minWidth: 60 }}>
        <span style={{ display: 'block', height: '100%', width: `${Math.max(0, Math.min(100, pct))}%`, background: 'var(--accent)', borderRadius: 4 }} />
      </span>
      <span style={{ fontSize: '0.78rem', minWidth: 48, textAlign: 'end' }}>{label}</span>
    </span>
  );
}

export default function CourseAnalyticsView({ courseId }: { courseId: string }) {
  const t = useTranslations('courseAnalytics');
  const format = useFormatter();
  const router = useRouter();
  const { user, isLoading } = useAuth();
  const [data, setData] = useState<Analytics | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isLoading && !user) router.push(`/login?redirect=${encodeURIComponent(`/instructor/analytics/${courseId}`)}`);
  }, [isLoading, user, router, courseId]);

  useEffect(() => {
    if (!user) return;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    authFetch(`/api/instructor/courses/${courseId}/analytics?tz=${encodeURIComponent(tz)}`)
      .then(async (r) => {
        if (r.status === 403 || r.status === 404) throw new Error(t('notYours'));
        if (!r.ok) throw new Error(t('loadFailed'));
        return r.json();
      })
      .then(setData)
      .catch((e: Error) => setError(e.message));
  }, [user, courseId, t]);

  const pct = (v: number | null) => (v === null ? '—' : t('pct', { value: v }));
  const monthName = (m: string) => format.dateTime(new Date(`${m}-15T12:00:00Z`), { month: 'long', year: 'numeric' });
  const maxMonth = Math.max(1, ...(data?.months ?? []).map((m) => m.enrolled));
  const dropTitle = data?.biggest_drop ? data.lessons.find((l) => l.lesson_id === data.biggest_drop!.lesson_id)?.title : null;

  return (
    <PageTemplate>
      <div style={{ maxWidth: 1000, margin: '0 auto', padding: '2rem 1rem 3rem', display: 'grid', gap: '1.25rem' }}>
        <Link href="/instructor/analytics" style={{ fontSize: '0.85rem', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <ArrowLeft size={14} aria-hidden="true" /> {t('allCourses')}
        </Link>
        {error ? <ErrorState body={error} /> : !data ? <LoadingState /> : (
          <>
            <h1 style={{ fontSize: 'clamp(1.4rem, 3vw, 1.9rem)', fontWeight: 800, margin: 0 }}>{data.course.title}</h1>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '1rem' }}>
              {[
                [t('enrolled'), format.number(data.enrolled)],
                [t('completedLearners'), `${format.number(data.completed)} (${pct(data.completion_pct)})`],
                [t('active30'), format.number(data.active_last_30_days)],
                [t('rating'), data.ratings.average ? t('ratingValue', { average: data.ratings.average, count: data.ratings.count }) : t('noRating')],
              ].map(([k, v]) => (
                <div key={k} style={card}>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{k}</div>
                  <div style={{ fontSize: '1.3rem', fontWeight: 800, marginTop: 4 }}>{v}</div>
                </div>
              ))}
            </div>

            <section style={card} aria-labelledby="ca-months">
              <h2 id="ca-months" style={{ margin: '0 0 0.75rem', fontSize: '1rem' }}>{t('enrolmentsByMonth')}</h2>
              {data.months.length === 0 ? <p style={{ margin: 0, color: 'var(--text-muted)' }}>{t('noEnrolments')}</p> : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                  <thead><tr><th scope="col" style={{ ...th, textAlign: 'start' }}>{t('month')}</th><th scope="col" style={{ ...th, width: '55%' }}>{t('newLearners')}</th><th scope="col" style={th}>{t('finishedSoFar')}</th></tr></thead>
                  <tbody>
                    {data.months.map((m) => (
                      <tr key={m.month}>
                        <th scope="row" style={{ ...td, textAlign: 'start', fontWeight: 500 }}>{monthName(m.month)}</th>
                        <td style={td}><Bar pct={(m.enrolled / maxMonth) * 100} label={format.number(m.enrolled)} /></td>
                        <td style={td}>{format.number(m.completed)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section style={card} aria-labelledby="ca-lessons">
              <h2 id="ca-lessons" style={{ margin: '0 0 0.25rem', fontSize: '1rem' }}>{t('lessonByLesson')}</h2>
              <p style={{ margin: '0 0 0.75rem', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                {data.biggest_drop && dropTitle
                  ? t('biggestDrop', { lesson: dropTitle, share: data.biggest_drop.share, lost: data.biggest_drop.lost })
                  : t('lessonHint')}
              </p>
              {data.lessons.length === 0 ? <p style={{ margin: 0, color: 'var(--text-muted)' }}>{t('noLessons')}</p> : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                    <thead><tr><th scope="col" style={{ ...th, textAlign: 'start' }}>{t('lesson')}</th><th scope="col" style={th}>{t('started')}</th><th scope="col" style={{ ...th, width: '40%' }}>{t('finishedShare')}</th></tr></thead>
                    <tbody>
                      {data.lessons.map((l) => (
                        <tr key={l.lesson_id} style={data.biggest_drop?.lesson_id === l.lesson_id ? { outline: '1px solid var(--warning)', outlineOffset: -1 } : undefined}>
                          <th scope="row" style={{ ...td, textAlign: 'start', fontWeight: 500 }}>{l.position}. {l.title}</th>
                          <td style={td}>{format.number(l.started)}</td>
                          <td style={td}><Bar pct={l.completed_pct} label={pct(l.completed_pct)} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section style={card} aria-labelledby="ca-quizzes">
              <h2 id="ca-quizzes" style={{ margin: '0 0 0.75rem', fontSize: '1rem' }}>{t('quizzes')}</h2>
              {data.quizzes.length === 0 ? <p style={{ margin: 0, color: 'var(--text-muted)' }}>{t('noQuizzes')}</p> : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                    <thead><tr>
                      <th scope="col" style={{ ...th, textAlign: 'start' }}>{t('quiz')}</th>
                      <th scope="col" style={th}>{t('learners')}</th>
                      <th scope="col" style={th}>{t('attempts')}</th>
                      <th scope="col" style={th}>{t('averageScore')}</th>
                      <th scope="col" style={th}>{t('passedFirstTry')}</th>
                      <th scope="col" style={th}>{t('passedEventually')}</th>
                    </tr></thead>
                    <tbody>
                      {data.quizzes.map((q) => (
                        <tr key={q.quiz_id}>
                          <th scope="row" style={{ ...td, textAlign: 'start', fontWeight: 500 }}>{q.lesson_title}<span style={{ display: 'block', fontSize: '0.72rem', color: 'var(--text-muted)' }}>{t('passMark', { score: q.pass_score })}</span></th>
                          <td style={td}>{format.number(q.learners)}</td>
                          <td style={td}>{format.number(q.attempts)}</td>
                          <td style={td}>{pct(q.average_score)}</td>
                          <td style={td}>{pct(q.first_try_pass_pct)}</td>
                          <td style={td}>{pct(q.passed_pct)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section style={card} aria-labelledby="ca-ratings">
              <h2 id="ca-ratings" style={{ margin: '0 0 0.75rem', fontSize: '1rem' }}>{t('ratings')}</h2>
              {data.ratings.count === 0 ? <p style={{ margin: 0, color: 'var(--text-muted)' }}>{t('noRating')}</p> : (
                <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.35rem', maxWidth: 420 }}>
                  {data.ratings.by_stars.map((r) => (
                    <li key={r.stars} style={{ display: 'grid', gridTemplateColumns: '64px 1fr', alignItems: 'center', fontSize: '0.85rem' }}>
                      <span>{t('stars', { count: r.stars })}</span>
                      <Bar pct={(r.count / data.ratings.count) * 100} label={format.number(r.count)} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </PageTemplate>
  );
}
