'use client';

// Practice home (phase A): today's review, practice by course or subject, placement tests.

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Brain, CloudOff, Compass, Repeat, Target } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/context/AuthContext';
import { API, authFetch } from '@/lib/auth';
import {
  errorCode,
  keepSession,
  pendingCount,
  skillName,
  syncAll,
  type PracticeKind,
  type PracticeSession,
  type PracticeToday,
  type SkillNode,
} from '@/lib/practice';

const card: React.CSSProperties = {
  background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16,
  padding: '1.25rem', marginBottom: '1rem',
};

export default function PracticePage() {
  const t = useTranslations('pages.practice');
  const locale = useLocale();
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const [today, setToday] = useState<PracticeToday | null>(null);
  const [failed, setFailed] = useState(false);
  const [grades, setGrades] = useState<SkillNode[]>([]);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(0);
  const [subject, setSubject] = useState('');

  useEffect(() => {
    if (!authLoading && !user) router.push('/login?redirect=%2Fpractice');
  }, [authLoading, user, router]);

  const load = () => {
    setFailed(false);
    authFetch('/api/practice/today')
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then(setToday)
      .catch(() => setFailed(true));
  };

  useEffect(() => {
    if (!user) return;
    load();
    setPending(pendingCount());
    fetch(`${API}/api/skills?framework=curriculum`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const all: SkillNode[] = d?.skills ?? [];
        const roots = new Set(all.filter((s) => !s.parent_id).map((s) => s.id));
        // Grade-level entries ("Mathematics, Grade 9") sit right under a subject
        setGrades(all.filter((s) => s.parent_id && roots.has(s.parent_id)));
      })
      .catch(() => setGrades([]));
  }, [user]);

  const subjects = useMemo(
    () => [...new Set(grades.map((g) => g.subject).filter((s): s is string => !!s))],
    [grades],
  );

  const sendPending = async () => {
    setBusy('sync');
    const sent = await syncAll();
    setPending(pendingCount());
    setNotice(sent > 0 ? t('pendingSent', { count: sent }) : t('stillOffline'));
    setBusy(null);
  };

  const start = async (kind: PracticeKind, scope: { course_id?: string; skill_id?: string }, key: string) => {
    setBusy(key);
    setNotice('');
    try {
      const res = await authFetch('/api/practice/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, ...scope, offline: kind !== 'placement' && offline }),
      });
      if (!res.ok) {
        const code = await errorCode(res);
        setNotice(
          code === 'NOTHING_TO_REVIEW' ? t('nothingToReview')
            : code === 'NO_PRACTICE_QUESTIONS' ? t('noQuestions')
              : t('startFailed'),
        );
        return;
      }
      const session: PracticeSession = await res.json();
      if (kind !== 'placement') keepSession(session);
      router.push(`/practice/${session.id}`);
    } catch {
      setNotice(t('startFailed'));
    } finally {
      setBusy(null);
    }
  };

  if (authLoading || (!today && !failed)) {
    return <PageTemplate><LoadingState /></PageTemplate>;
  }

  return (
    <PageTemplate>
      <div style={{ maxWidth: 860, margin: '0 auto', padding: '2rem 1rem 3rem' }}>
        <h1 style={{ fontSize: 'clamp(1.5rem, 3vw, 2rem)', fontWeight: 800, margin: '0 0 0.25rem', display: 'flex', alignItems: 'center', gap: 10 }}>
          <Brain aria-hidden="true" size={26} /> {t('title')}
        </h1>
        <p style={{ color: 'var(--text-secondary)', margin: '0 0 1rem' }}>{t('intro')}</p>
        <p style={{ margin: '0 0 1.25rem' }}>
          <Link href="/my-skills" style={{ color: 'var(--accent-text)', fontWeight: 700 }}>{t('mySkillsLink')}</Link>
          {' · '}
          <Link href="/skills" style={{ color: 'var(--accent-text)', fontWeight: 700 }}>{t('skillsMapLink')}</Link>
        </p>

        <p role="status" aria-live="polite" style={{ minHeight: '1.25rem', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>{notice}</p>

        {failed || !today ? (
          <ErrorState onRetry={load} />
        ) : (
          <>
            {pending > 0 && (
              <div style={{ ...card, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <CloudOff aria-hidden="true" size={20} />
                <span style={{ flex: 1 }}>{t('pendingAnswers', { count: pending })}</span>
                <button className="btn-ghost" onClick={sendPending} disabled={busy === 'sync'}>{t('sendNow')}</button>
              </div>
            )}

            <section aria-labelledby="review-h" style={card}>
              <h2 id="review-h" style={{ fontSize: '1.15rem', fontWeight: 800, margin: '0 0 0.4rem', display: 'flex', alignItems: 'center', gap: 8 }}>
                <Repeat aria-hidden="true" size={20} /> {t('reviewTitle')}
              </h2>
              <p style={{ margin: '0 0 0.9rem', color: 'var(--text-secondary)' }}>
                {today.practised_skills === 0
                  ? t('reviewNone')
                  : today.due_skills > 0
                    ? t('reviewDue', { count: today.due_skills })
                    : today.reviewed_today ? t('reviewDoneToday') : t('reviewNotDue')}
              </p>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                {today.open_session && (
                  <Link className="btn-primary" href={`/practice/${today.open_session.id}`}>
                    {t('continueSession', { answered: today.open_session.answered, total: today.open_session.max_items })}
                  </Link>
                )}
                <button
                  className={today.open_session ? 'btn-ghost' : 'btn-primary'}
                  onClick={() => start('review', {}, 'review')}
                  disabled={busy !== null || today.practised_skills === 0}
                >
                  {t('startReview')}
                </button>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.88rem' }}>
                  <input type="checkbox" checked={offline} onChange={(e) => setOffline(e.target.checked)} />
                  {t('offlineToggle')}
                </label>
              </div>
              <p style={{ margin: '0.6rem 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('offlineHint')}</p>
            </section>

            <section aria-labelledby="courses-h" style={card}>
              <h2 id="courses-h" style={{ fontSize: '1.15rem', fontWeight: 800, margin: '0 0 0.4rem', display: 'flex', alignItems: 'center', gap: 8 }}>
                <Target aria-hidden="true" size={20} /> {t('coursesTitle')}
              </h2>
              {today.courses.length === 0 ? (
                <p style={{ margin: 0, color: 'var(--text-secondary)' }}>{t('coursesNone')}</p>
              ) : (
                <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                  {today.courses.map((c) => (
                    <li key={c.id} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', padding: '0.6rem 0', borderTop: '1px solid var(--border-subtle)' }}>
                      <span style={{ flex: 1, minWidth: 180, fontWeight: 600 }}>{c.title}</span>
                      <button className="btn-ghost" onClick={() => start('adaptive', { course_id: c.id }, `a-${c.id}`)} disabled={busy !== null}
                        aria-label={t('practiseCourse', { title: c.title })}>
                        {t('practise')}
                      </button>
                      <button className="btn-ghost" onClick={() => start('placement', { course_id: c.id }, `p-${c.id}`)} disabled={busy !== null}
                        aria-label={t('placementFor', { title: c.title })}>
                        {t('placement')}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section aria-labelledby="subjects-h" style={card}>
              <h2 id="subjects-h" style={{ fontSize: '1.15rem', fontWeight: 800, margin: '0 0 0.4rem', display: 'flex', alignItems: 'center', gap: 8 }}>
                <Compass aria-hidden="true" size={20} /> {t('subjectsTitle')}
              </h2>
              <p style={{ margin: '0 0 0.8rem', color: 'var(--text-secondary)' }}>{t('subjectsIntro')}</p>
              <label htmlFor="subject-pick" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 700, marginBottom: 4 }}>{t('subjectLabel')}</label>
              <select id="subject-pick" value={subject} onChange={(e) => setSubject(e.target.value)}
                style={{ padding: '0.5rem', borderRadius: 8, border: '1px solid var(--card-border)', background: 'var(--bg-surface)', color: 'var(--text-primary)', minWidth: 220 }}>
                <option value="">{t('subjectChoose')}</option>
                {subjects.map((s) => {
                  const root = grades.find((g) => g.subject === s);
                  return <option key={s} value={s}>{root ? skillName(root, locale).split(',')[0] : s}</option>;
                })}
              </select>
              {subject && (
                <ul style={{ listStyle: 'none', margin: '0.8rem 0 0', padding: 0 }}>
                  {grades.filter((g) => g.subject === subject).map((g) => (
                    <li key={g.id} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', padding: '0.5rem 0', borderTop: '1px solid var(--border-subtle)' }}>
                      <span style={{ flex: 1, minWidth: 180 }}>{skillName(g, locale)}</span>
                      <button className="btn-ghost" onClick={() => start('adaptive', { skill_id: g.id }, `s-${g.id}`)} disabled={busy !== null}
                        aria-label={t('practiseCourse', { title: skillName(g, locale) })}>
                        {t('practise')}
                      </button>
                      <button className="btn-ghost" onClick={() => start('placement', { skill_id: g.id }, `sp-${g.id}`)} disabled={busy !== null}
                        aria-label={t('placementFor', { title: skillName(g, locale) })}>
                        {t('placement')}
                      </button>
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
