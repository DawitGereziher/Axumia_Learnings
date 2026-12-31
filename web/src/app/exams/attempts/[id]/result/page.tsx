'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Check, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import PredictionCard, { PlanDay, Prediction, Weak, skillName } from '@/components/exams/PredictionCard';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';

interface Result {
  id: string;
  status: string;
  blueprint: { slug: string; title: string; title_am: string | null; pass_percent: number };
  correct: number;
  total: number;
  percent: number;
  by_skill: { skill_id: string; correct: number; total: number; name: string | null; name_am: string | null }[];
  questions: { id: string; type: string; stem: string; options: string[]; correct: string; explanation: string | null; answer: string | null; is_correct: boolean }[];
  prediction: Prediction;
  weak_skills: Weak[];
  plan: PlanDay[];
}

const card: React.CSSProperties = {
  background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.25rem', marginBottom: '1rem',
};

export default function ExamResultPage() {
  const t = useTranslations('exams');
  const locale = useLocale();
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const { user, isLoading: authLoading } = useAuth();
  const [r, setR] = useState<Result | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) router.push(`/login?redirect=${encodeURIComponent(`/exams/attempts/${id}/result`)}`);
  }, [authLoading, user, router, id]);

  useEffect(() => {
    if (!user) return;
    authFetch(`/api/exams/attempts/${id}/result`)
      .then((res) => {
        if (res.status === 409) { router.replace(`/exams/attempts/${id}`); return null; }
        return res.ok ? res.json() : Promise.reject(res);
      })
      .then((d) => { if (d) setR(d); })
      .catch(() => setFailed(true));
  }, [user, id, router]);

  if (authLoading || (!r && !failed)) return <PageTemplate><LoadingState /></PageTemplate>;
  if (failed || !r) return <PageTemplate><ErrorState /></PageTemplate>;

  const passed = r.percent >= r.blueprint.pass_percent;
  const optionText = (q: Result['questions'][number], v: string | null) => {
    if (v === null || v === '') return t('noAnswer');
    if (q.type === 'text') return v;
    return q.options[Number(v)] ?? v;
  };

  return (
    <PageTemplate>
      <div style={{ maxWidth: 860, margin: '0 auto', padding: '2rem 1rem' }}>
        <Link href={`/exams/${r.blueprint.slug}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)', textDecoration: 'none', marginBottom: '1rem' }}>
          <ArrowLeft aria-hidden="true" size={16} /> {(locale === 'am' && r.blueprint.title_am) || r.blueprint.title}
        </Link>
        <h1 style={{ fontSize: '1.6rem', margin: '0 0 0.25rem' }}>{t('resultTitle')}</h1>
        <p style={{ fontSize: '2.2rem', fontWeight: 800, margin: '0 0 0.25rem', color: passed ? 'var(--success)' : 'var(--text-primary)' }}>
          {t('percent', { value: Math.round(r.percent) })}
        </p>
        <p style={{ margin: '0 0 1.25rem', color: 'var(--text-secondary)' }}>
          {t('score', { correct: r.correct, total: r.total, percent: Math.round(r.percent) })}
          {r.status === 'expired' ? ` ${t('timeRanOutNote')}` : ''}
        </p>

        {r.by_skill.length > 0 && (
          <section style={card} aria-labelledby="exam-by-skill">
            <h2 id="exam-by-skill" style={{ margin: '0 0 0.75rem', fontSize: '1.1rem' }}>{t('bySkillTitle')}</h2>
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}>
              {r.by_skill.map((b) => {
                const pct = b.total ? Math.round((b.correct / b.total) * 100) : 0;
                return (
                  <li key={b.skill_id}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem' }}>
                      <span>{skillName(b, locale) || t('otherTopics')}</span>
                      <span>{t('fraction', { correct: b.correct, total: b.total })}</span>
                    </div>
                    <div role="presentation" style={{ height: 8, borderRadius: 4, background: 'var(--overlay-1)', overflow: 'hidden' }}>
                      <div style={{ width: `${pct}%`, height: '100%', background: pct >= 50 ? 'var(--success)' : 'var(--warning)' }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <PredictionCard prediction={r.prediction} weak={r.weak_skills} plan={r.plan} passPercent={r.blueprint.pass_percent} />

        <section aria-labelledby="exam-review">
          <h2 id="exam-review" style={{ fontSize: '1.1rem', margin: '0 0 0.75rem' }}>{t('reviewTitle')}</h2>
          <ol style={{ paddingInlineStart: '1.25rem', display: 'grid', gap: '0.9rem' }}>
            {r.questions.map((q) => (
              <li key={q.id}>
                <p style={{ margin: '0 0 0.25rem', fontWeight: 600, whiteSpace: 'pre-wrap' }}>{q.stem}</p>
                <p style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 6, color: q.is_correct ? 'var(--success)' : 'var(--error)' }}>
                  {q.is_correct ? <Check aria-hidden="true" size={16} /> : <X aria-hidden="true" size={16} />}
                  {t('yourAnswerWas', { answer: optionText(q, q.answer) })}
                  <span className="sr-only">{q.is_correct ? t('right') : t('wrong')}</span>
                </p>
                {!q.is_correct && <p style={{ margin: 0 }}>{t('correctAnswer', { answer: optionText(q, q.correct) })}</p>}
                {q.explanation && <p style={{ margin: '0.25rem 0 0', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>{q.explanation}</p>}
              </li>
            ))}
          </ol>
        </section>
        <p><Link href="/exams" style={{ fontWeight: 700 }}>{t('backToExams')}</Link></p>
      </div>
    </PageTemplate>
  );
}
