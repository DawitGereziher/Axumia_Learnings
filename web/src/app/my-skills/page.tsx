'use client';

// What the learner knows (phase A): mastered, learning and fading skills, grouped by subject.

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { GraduationCap } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';
import { skillName, type MySkill, type SkillStatus } from '@/lib/practice';

interface Mine {
  summary: { mastered: number; learning: number; fading: number; due_for_review: number; mastered_this_week: number };
  skills: MySkill[];
}

const STATUS_COLOUR: Record<SkillStatus, string> = {
  mastered: 'var(--success)',
  learning: 'var(--accent)',
  fading: 'var(--warning)',
  new: 'var(--text-muted)',
};

export default function MySkillsPage() {
  const t = useTranslations('pages.mySkills');
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const [data, setData] = useState<Mine | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<'all' | SkillStatus>('all');

  useEffect(() => {
    if (!authLoading && !user) router.push('/login?redirect=%2Fmy-skills');
  }, [authLoading, user, router]);

  const load = () => {
    setFailed(false);
    authFetch('/api/mastery/me')
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then(setData)
      .catch(() => setFailed(true));
  };
  useEffect(() => { if (user) load(); }, [user]);

  const groups = useMemo(() => {
    const out = new Map<string, MySkill[]>();
    for (const s of data?.skills ?? []) {
      if (filter !== 'all' && s.status !== filter) continue;
      const key = s.unit ? skillName(s.unit, locale) : t('otherSkills');
      out.set(key, [...(out.get(key) ?? []), s]);
    }
    return [...out.entries()];
  }, [data, filter, locale, t]);

  if (authLoading || (!data && !failed)) return <PageTemplate><LoadingState /></PageTemplate>;

  const tile = (label: string, value: number, colour: string) => (
    <div style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 14, padding: '0.9rem 1rem', minWidth: 130, flex: '1 1 130px' }}>
      <div style={{ fontSize: '1.6rem', fontWeight: 800, color: colour }}>{format.number(value)}</div>
      <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>{label}</div>
    </div>
  );

  return (
    <PageTemplate>
      <div style={{ maxWidth: 900, margin: '0 auto', padding: '2rem 1rem 3rem' }}>
        <h1 style={{ fontSize: 'clamp(1.5rem, 3vw, 2rem)', fontWeight: 800, margin: '0 0 0.25rem', display: 'flex', alignItems: 'center', gap: 10 }}>
          <GraduationCap aria-hidden="true" size={26} /> {t('title')}
        </h1>
        <p style={{ color: 'var(--text-secondary)', margin: '0 0 1.25rem' }}>{t('intro')}</p>

        {failed || !data ? (
          <ErrorState onRetry={load} />
        ) : data.skills.length === 0 ? (
          <EmptyState title={t('emptyTitle')} body={t('emptyBody')}
            action={<Link className="btn-primary" href="/practice">{t('startPractice')}</Link>} />
        ) : (
          <>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: '1.25rem' }}>
              {tile(t('mastered'), data.summary.mastered, STATUS_COLOUR.mastered)}
              {tile(t('learning'), data.summary.learning, STATUS_COLOUR.learning)}
              {tile(t('fading'), data.summary.fading, STATUS_COLOUR.fading)}
              {tile(t('masteredThisWeek'), data.summary.mastered_this_week, 'var(--text-primary)')}
            </div>
            {data.summary.due_for_review > 0 && (
              <p style={{ margin: '0 0 1rem' }}>
                {t('dueNote', { count: data.summary.due_for_review })}{' '}
                <Link href="/practice" style={{ color: 'var(--accent-text)', fontWeight: 700 }}>{t('reviewNow')}</Link>
              </p>
            )}
            <label htmlFor="skill-filter" style={{ fontSize: '0.85rem', fontWeight: 700, marginRight: 8 }}>{t('show')}</label>
            <select id="skill-filter" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}
              style={{ padding: '0.45rem', borderRadius: 8, border: '1px solid var(--card-border)', background: 'var(--bg-surface)', color: 'var(--text-primary)', marginBottom: '1rem' }}>
              <option value="all">{t('showAll')}</option>
              <option value="mastered">{t('mastered')}</option>
              <option value="learning">{t('learning')}</option>
              <option value="fading">{t('fading')}</option>
            </select>

            {groups.map(([unit, skills]) => (
              <section key={unit} aria-label={unit} style={{ marginBottom: '1.25rem' }}>
                <h2 style={{ fontSize: '1rem', fontWeight: 800, margin: '0 0 0.5rem' }}>{unit}</h2>
                <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
                  {skills.map((s) => {
                    const pct = Math.round(s.p_known * 100);
                    return (
                      <li key={s.skill_id} style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 12, padding: '0.75rem 0.9rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 700 }}>{skillName(s, locale)}</span>
                          <span style={{ fontSize: '0.82rem', fontWeight: 700, color: STATUS_COLOUR[s.status] }}>{t(`status.${s.status}`)}</span>
                        </div>
                        <div role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}
                          aria-label={t('knownLabel', { name: skillName(s, locale), pct })}
                          style={{ height: 8, borderRadius: 999, background: 'var(--bg-surface)', marginTop: 8, overflow: 'hidden' }}>
                          <div style={{ width: `${pct}%`, height: '100%', background: STATUS_COLOUR[s.status] }} />
                        </div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 6 }}>
                          {t('answers', { correct: s.correct, attempts: s.attempts })}
                          {s.next_review_at && <> · {t('reviewOn', { date: format.dateTime(new Date(s.next_review_at), { dateStyle: 'medium' }) })}</>}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </>
        )}
      </div>
    </PageTemplate>
  );
}
