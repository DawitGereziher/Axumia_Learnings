'use client';

// Predicted score, weakest skills and a 7-day plan (phase C, docs/EXAMS.md). Each plan day
// starts adaptive practice on its skills.

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { authFetch } from '@/lib/auth';

export interface Prediction {
  percent: number;
  low: number;
  high: number;
  confidence: 'low' | 'medium' | 'high';
  pass_chance: number;
  evidence_answers: number;
  mocks_used: number;
}
export interface NamedSkill { id?: string; skill_id?: string; name?: string | null; name_am?: string | null }
export interface PlanDay { day: number; questions: number; skills: NamedSkill[] }
export interface Weak extends NamedSkill { gain: number; p_known: number }

const card: React.CSSProperties = {
  background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.25rem', marginBottom: '1rem',
};

export function skillName(s: NamedSkill, locale: string) {
  return (locale === 'am' && s.name_am) || s.name || '';
}

export default function PredictionCard({
  prediction, weak, plan, passPercent,
}: { prediction: Prediction; weak: Weak[]; plan: PlanDay[]; passPercent: number }) {
  const t = useTranslations('exams');
  const locale = useLocale();
  const router = useRouter();
  const [busy, setBusy] = useState<number | null>(null);
  const [notice, setNotice] = useState('');

  const practise = async (day: PlanDay) => {
    const skill = day.skills[0];
    if (!skill?.id) return;
    setBusy(day.day);
    setNotice('');
    try {
      const res = await authFetch('/api/practice/sessions', {
        method: 'POST',
        body: JSON.stringify({ kind: 'adaptive', skill_id: skill.id }),
      });
      if (!res.ok) { setNotice(t('practiceFailed')); return; }
      const s = await res.json();
      router.push(`/practice/${s.id}`);
    } catch {
      setNotice(t('practiceFailed'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <section style={card} aria-labelledby="exam-prediction">
        <h2 id="exam-prediction" style={{ margin: '0 0 0.5rem', fontSize: '1.1rem' }}>{t('predictionTitle')}</h2>
        <p style={{ margin: '0 0 0.25rem', fontSize: '2rem', fontWeight: 800 }}>
          {t('percent', { value: Math.round(prediction.percent) })}
        </p>
        <p style={{ margin: '0 0 0.5rem', color: 'var(--text-secondary)' }}>
          {t('range', { low: Math.round(prediction.low), high: Math.round(prediction.high) })}{' '}
          {t(`confidence.${prediction.confidence}`)}
        </p>
        <p style={{ margin: 0 }}>
          {t('passChance', { chance: Math.round(prediction.pass_chance * 100), pass: passPercent })}
        </p>
        <p style={{ margin: '0.5rem 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
          {t('predictionBasis', { answers: prediction.evidence_answers, mocks: prediction.mocks_used })}
        </p>
      </section>

      {weak.length > 0 && (
        <section style={card} aria-labelledby="exam-weak">
          <h2 id="exam-weak" style={{ margin: '0 0 0.5rem', fontSize: '1.1rem' }}>{t('weakTitle')}</h2>
          <ul style={{ margin: 0, paddingInlineStart: '1.1rem', display: 'grid', gap: 4 }}>
            {weak.map((w) => (
              <li key={w.skill_id}>
                {skillName(w, locale)}: {t('gain', { points: w.gain })}
              </li>
            ))}
          </ul>
        </section>
      )}

      {plan.length > 0 && (
        <section style={card} aria-labelledby="exam-plan">
          <h2 id="exam-plan" style={{ margin: '0 0 0.5rem', fontSize: '1.1rem' }}>{t('planTitle')}</h2>
          <p style={{ margin: '0 0 0.75rem', color: 'var(--text-secondary)' }}>{t('planIntro')}</p>
          {notice && <p role="status">{notice}</p>}
          <ol style={{ margin: 0, paddingInlineStart: '1.2rem', display: 'grid', gap: '0.5rem' }}>
            {plan.map((d) => (
              <li key={d.day}>
                <span style={{ fontWeight: 600 }}>{t('planDay', { day: d.day })}</span>{' '}
                {d.skills.map((s) => skillName(s, locale)).join(', ')} ({t('planQuestions', { count: d.questions })}){' '}
                <button type="button" className="btn-ghost" disabled={busy !== null} onClick={() => practise(d)}>
                  {busy === d.day ? t('starting') : t('practiseNow')}
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}
