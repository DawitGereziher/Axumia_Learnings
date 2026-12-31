'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Crown, GraduationCap, Trophy, Users } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { authFetch } from '@/lib/auth';
import { useAuth } from '@/context/AuthContext';
import { InstructorTable, LearnerTable } from './LeaderboardTables';
import { MyStandingCard, PrivacyPanel } from './LeaderboardPanels';
import {
  INSTRUCTOR_PERIODS,
  LEARNER_PERIODS,
  PERIOD_KEYS,
  type Board,
  type InstructorBoardResponse,
  type LearnerBoardResponse,
  type MyStanding,
  type Period,
  type Preferences,
} from './leaderboard-types';

const card: React.CSSProperties = {
  background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 20,
};

function pill(active: boolean): React.CSSProperties {
  return {
    padding: '0.5rem 1rem', borderRadius: 999, border: '1px solid',
    background: active ? 'var(--pine-deep)' : 'transparent',
    borderColor: active ? 'var(--pine-deep)' : 'var(--card-border)',
    color: active ? '#fff' : 'var(--text-primary)',
    fontSize: '0.86rem', fontWeight: 700, cursor: 'pointer',
  };
}

export default function LeaderboardPage() {
  const t = useTranslations('pages.leaderboard');
  const format = useFormatter();
  const { user, isLoading: authLoading } = useAuth();

  const [board, setBoard] = useState<Board>('learners');
  const [learnerPeriod, setLearnerPeriod] = useState<Period>('week');
  const [instructorPeriod, setInstructorPeriod] = useState<Period>('month');
  const [courseId, setCourseId] = useState('');
  // Bumped after a privacy change, so the board and my standing are read again
  const [reloadKey, setReloadKey] = useState(0);

  // Each answer is kept with the request it answers, so a stale answer never shows as current
  const [learnerResult, setLearnerResult] = useState<{ key: string; data: LearnerBoardResponse | null; failed: boolean } | null>(null);
  const [instructorResult, setInstructorResult] = useState<{ key: string; data: InstructorBoardResponse | null; failed: boolean } | null>(null);
  const [mine, setMine] = useState<{ key: string; me: MyStanding | null; prefs: Preferences | null } | null>(null);

  const period = board === 'learners' ? learnerPeriod : instructorPeriod;
  const periods = board === 'learners' ? LEARNER_PERIODS : INSTRUCTOR_PERIODS;
  const courseQuery = courseId ? `course_id=${encodeURIComponent(courseId)}` : '';
  const learnerUrl = `/api/leaderboards/learners?period=${learnerPeriod}${courseQuery ? `&${courseQuery}` : ''}`;
  const instructorUrl = `/api/leaderboards/instructors?period=${instructorPeriod}`;
  const boardKey = `${board === 'learners' ? learnerUrl : instructorUrl}#${reloadKey}`;
  const mineKey = user ? `${user.id}:${courseQuery}#${reloadKey}` : '';

  // The boards are public; with a session the viewer's own row is marked.
  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;
    const isLearners = board === 'learners';
    authFetch(isLearners ? learnerUrl : instructorUrl)
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then((data) => {
        if (cancelled) return;
        // Anything without a list of rows counts as a failed read, never as a crash
        const ok = !!data && Array.isArray((data as { entries?: unknown }).entries);
        if (isLearners) setLearnerResult({ key: boardKey, data: ok ? (data as LearnerBoardResponse) : null, failed: !ok });
        else setInstructorResult({ key: boardKey, data: ok ? (data as InstructorBoardResponse) : null, failed: !ok });
      })
      .catch(() => {
        if (cancelled) return;
        if (isLearners) setLearnerResult({ key: boardKey, data: null, failed: true });
        else setInstructorResult({ key: boardKey, data: null, failed: true });
      });
    return () => { cancelled = true; };
  }, [board, learnerUrl, instructorUrl, boardKey, authLoading]);

  useEffect(() => {
    if (authLoading || !user) return;
    let cancelled = false;
    const read = (url: string) => authFetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    Promise.all([
      read(`/api/leaderboards/me${courseQuery ? `?${courseQuery}` : ''}`),
      read('/api/leaderboards/preferences'),
    ]).then(([m, p]) => {
      if (!cancelled) setMine({ key: mineKey, me: m as MyStanding | null, prefs: p as Preferences | null });
    });
    return () => { cancelled = true; };
  }, [authLoading, user, courseQuery, mineKey]);

  const learners = learnerResult?.data ?? null;
  const instructors = instructorResult?.data ?? null;
  const result = board === 'learners' ? learnerResult : instructorResult;
  const loading = result?.key !== boardKey;
  const loadFailed = !loading && !!result?.failed;
  const me = user && mine ? mine.me : null;
  const prefs = user && mine ? mine.prefs : null;

  const current = board === 'learners' ? learners : instructors;
  const resetsAt = current?.resets_at ? new Date(current.resets_at) : null;
  const scopeTitle = board === 'learners' && learners?.course ? learners.course.title : t('scopeGlobal');
  const caption = `${board === 'learners' ? t('tabLearners') : t('tabInstructors')}, ${t(PERIOD_KEYS[period])}, ${scopeTitle}`;

  const learnerStanding = useMemo(() => me?.learner.find((s) => s.period === learnerPeriod) ?? null, [me, learnerPeriod]);
  const instructorStanding = useMemo(() => me?.instructor?.find((s) => s.period === instructorPeriod) ?? null, [me, instructorPeriod]);

  const onPrefsSaved = (next: Preferences) => {
    setMine((m) => (m ? { ...m, prefs: next } : m));
    setReloadKey((k) => k + 1);
  };

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-primary)', color: 'var(--text-primary)', display: 'flex', flexDirection: 'column' }}>
      <Navbar />

      <main style={{ paddingTop: '80px', flex: 1 }}>
        <div style={{ width: '100%', maxWidth: 1280, margin: '0 auto', padding: '1.5rem clamp(1rem, 2.5vw, 2.5rem) 5rem', boxSizing: 'border-box' }}>

          <div style={{ background: 'var(--pine-deep)', borderRadius: 24, padding: 'clamp(1.75rem, 3.5vw, 2.75rem)', color: '#fff', marginBottom: '1.75rem' }}>
            <div aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: '#fde047', fontWeight: 800, fontSize: '0.8rem', letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: '0.75rem' }}>
              <Crown size={16} /> Axumia
            </div>
            <h1 style={{ fontFamily: 'Outfit, sans-serif', fontWeight: 800, fontSize: 'clamp(1.9rem, 3.5vw, 2.6rem)', margin: '0 0 0.6rem', color: '#fff' }}>
              {t('title')}
            </h1>
            <p style={{ margin: 0, maxWidth: 720, lineHeight: 1.6, color: '#fff' }}>{t('intro')}</p>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
            <div role="tablist" aria-label={t('tabsLabel')} style={{ display: 'inline-flex', gap: 4, padding: 4, borderRadius: 999, background: 'var(--card-bg)', border: '1px solid var(--card-border)' }}>
              {(['learners', 'instructors'] as Board[]).map((b) => (
                <button
                  key={b}
                  type="button"
                  role="tab"
                  id={`tab-${b}`}
                  aria-selected={board === b}
                  aria-controls="leaderboard-panel"
                  onClick={() => setBoard(b)}
                  style={{ ...pill(board === b), border: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  {b === 'learners' ? <Users size={16} aria-hidden="true" /> : <GraduationCap size={16} aria-hidden="true" />}
                  {b === 'learners' ? t('tabLearners') : t('tabInstructors')}
                </button>
              ))}
            </div>

            <div role="group" aria-label={t('periodLabel')} style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {periods.map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={period === p}
                  onClick={() => (board === 'learners' ? setLearnerPeriod(p) : setInstructorPeriod(p))}
                  style={pill(period === p)}
                >
                  {t(PERIOD_KEYS[p])}
                </button>
              ))}
            </div>
          </div>

          {board === 'learners' && me && me.courses.length > 0 && (
            <div style={{ marginBottom: '1.25rem', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <label htmlFor="leaderboard-scope" style={{ fontWeight: 700, fontSize: '0.9rem' }}>{t('scopeLabel')}</label>
              <select
                id="leaderboard-scope"
                value={courseId}
                onChange={(e) => setCourseId(e.target.value)}
                style={{ padding: '0.5rem 0.75rem', borderRadius: 12, border: '1px solid var(--card-border)', background: 'var(--card-bg)', color: 'var(--text-primary)', maxWidth: '100%' }}
              >
                <option value="">{t('scopeGlobal')}</option>
                {me.courses.map((c) => (
                  <option key={c.id} value={c.id}>{c.title}</option>
                ))}
              </select>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: '1.5rem', alignItems: 'start' }}>
            <section
              id="leaderboard-panel"
              role="tabpanel"
              aria-labelledby={`tab-${board}`}
              style={{ ...card, overflow: 'hidden', gridColumn: '1 / -1' }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, padding: '1rem 1.25rem', borderBottom: '1px solid var(--card-border)' }}>
                <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800 }}>
                  {scopeTitle} · {t(PERIOD_KEYS[period])}
                </h2>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', color: 'var(--text-secondary)', fontSize: '0.86rem' }}>
                  {current && <span>{t('rankedCount', { count: current.total_ranked })}</span>}
                  {resetsAt && <span>{t('resetsOn', { date: format.dateTime(resetsAt, { dateStyle: 'medium' }) })}</span>}
                </div>
              </div>

              {loading && !current ? (
                <div aria-busy="true" style={{ padding: '1.5rem', display: 'grid', gap: 12 }}>
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} style={{ height: 48, borderRadius: 12, background: 'var(--bg-secondary)' }} />
                  ))}
                </div>
              ) : loadFailed ? (
                <p role="alert" style={{ padding: '3rem 1.5rem', textAlign: 'center', color: 'var(--text-secondary)', margin: 0 }}>{t('loadFailed')}</p>
              ) : !current || current.entries.length === 0 ? (
                <div style={{ padding: '3.5rem 1.5rem', textAlign: 'center' }}>
                  <Trophy size={44} aria-hidden="true" style={{ color: 'var(--text-secondary)', marginBottom: 12 }} />
                  <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
                    {board === 'learners' ? t('emptyLearners') : t('emptyInstructors')}
                  </p>
                </div>
              ) : board === 'learners' ? (
                <LearnerTable entries={(current as LearnerBoardResponse).entries} caption={caption} />
              ) : (
                <InstructorTable entries={(current as InstructorBoardResponse).entries} caption={caption} />
              )}
            </section>

            {user ? (
              <MyStandingCard
                board={board}
                learner={learnerStanding}
                instructor={instructorStanding}
                isInstructor={!!me?.instructor}
                learnerCap={me?.learner_cap ?? 100}
              />
            ) : (
              !authLoading && (
                <section style={{ ...card, padding: '1.25rem' }}>
                  <h2 style={{ margin: '0 0 0.5rem', fontSize: '1.05rem', fontWeight: 800 }}>{t('myPositionTitle')}</h2>
                  <p style={{ margin: '0 0 1rem', color: 'var(--text-secondary)' }}>{t('signInPrompt')}</p>
                  <Link href="/login?next=/leaderboard" style={{ ...pill(true), display: 'inline-block', textDecoration: 'none' }}>{t('signIn')}</Link>
                </section>
              )
            )}

            {user && prefs && <PrivacyPanel prefs={prefs} onSaved={onPrefsSaved} />}

            <section style={{ ...card, padding: '1.25rem' }}>
              <h2 style={{ margin: '0 0 0.75rem', fontSize: '1.05rem', fontWeight: 800 }}>{t('howTitle')}</h2>
              <p style={{ margin: '0 0 0.75rem', lineHeight: 1.6, color: 'var(--text-secondary)' }}>
                {t('howLearners', { cap: format.number(learners?.daily_xp_cap ?? me?.daily_xp_cap ?? 500) })}
              </p>
              <p style={{ margin: 0, lineHeight: 1.6, color: 'var(--text-secondary)' }}>
                {t('howInstructors', { cap: format.number(instructors?.learner_cap ?? me?.learner_cap ?? 100) })}
              </p>
            </section>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
