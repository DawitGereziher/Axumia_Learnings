'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Clock } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import PredictionCard, { PlanDay, Prediction, Weak } from '@/components/exams/PredictionCard';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';

interface Detail {
  id: string;
  slug: string;
  title: string;
  title_am: string | null;
  duration_min: number;
  question_count: number;
  pass_percent: number;
  format_note: string | null;
  available_questions: number;
  history: { id: string; percent: number | null; correct: number | null; total: number | null; submitted_at: string | null; status: string }[];
  prediction: Prediction;
  weak_skills: Weak[];
  plan: PlanDay[];
}

export default function ExamDetailPage() {
  const t = useTranslations('exams');
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const { slug } = useParams<{ slug: string }>();
  const { user, isLoading: authLoading } = useAuth();
  const [exam, setExam] = useState<Detail | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [supCode, setSupCode] = useState('');

  useEffect(() => {
    if (!authLoading && !user) router.push(`/login?redirect=${encodeURIComponent(`/exams/${slug}`)}`);
  }, [authLoading, user, router, slug]);

  useEffect(() => {
    if (!user) return;
    authFetch(`/api/exams/${encodeURIComponent(slug)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then(setExam)
      .catch(() => setFailed(true));
  }, [user, slug]);

  const start = async () => {
    if (!exam) return;
    setBusy(true);
    setNotice('');
    try {
      const res = await authFetch('/api/exams/attempts', { method: 'POST', body: JSON.stringify({ blueprint_id: exam.id, ...(supCode.trim() ? { supervision_code: supCode.trim() } : {}) }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice(body?.code === 'EXAM_NOT_ENOUGH_QUESTIONS' ? t('comingSoon') : supCode.trim() && typeof body?.message === 'string' ? body.message : t('startFailed'));
        return;
      }
      router.push(`/exams/attempts/${body.id}`);
    } catch {
      setNotice(t('startFailed'));
    } finally {
      setBusy(false);
    }
  };

  if (authLoading || (!exam && !failed)) return <PageTemplate><LoadingState /></PageTemplate>;
  if (failed || !exam) return <PageTemplate><ErrorState /></PageTemplate>;

  return (
    <PageTemplate>
      <div style={{ maxWidth: 860, margin: '0 auto', padding: '2rem 1rem' }}>
        <Link href="/exams" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)', textDecoration: 'none', marginBottom: '1rem' }}>
          <ArrowLeft aria-hidden="true" size={16} /> {t('title')}
        </Link>
        <h1 style={{ fontSize: '1.6rem', margin: '0 0 0.5rem' }}>{(locale === 'am' && exam.title_am) || exam.title}</h1>
        <p style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)', margin: '0 0 0.5rem' }}>
          <Clock aria-hidden="true" size={16} /> {t('shape', { questions: exam.question_count, minutes: exam.duration_min })}
        </p>
        {exam.format_note && <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0 0 1rem' }}>{exam.format_note}</p>}
        <p style={{ margin: '0 0 1rem' }}>{t('rules')}</p>
        {notice && <p role="status" style={{ color: 'var(--warning)' }}>{notice}</p>}
        <details style={{ margin: '0 0 0.75rem' }}>
          <summary style={{ cursor: 'pointer' }}>{t('supervisedSummary')}</summary>
          <label style={{ display: 'grid', gap: 4, marginTop: 8, maxWidth: 280 }}>
            {t('supervisionCode')}
            <input value={supCode} onChange={(e) => setSupCode(e.target.value)} maxLength={16} autoComplete="off"
              style={{ padding: '0.5rem 0.65rem', borderRadius: 8, border: '1px solid var(--card-border)', background: 'var(--bg-surface)', color: 'var(--text-primary)', textTransform: 'uppercase' }} />
          </label>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0.4rem 0 0' }}>{t('supervisedHint')}</p>
        </details>
        <button type="button" className="btn-primary" disabled={busy || exam.available_questions < Math.min(10, exam.question_count)} onClick={start} style={{ marginBottom: '1.5rem' }}>
          {busy ? t('starting') : t('start')}
        </button>

        <PredictionCard prediction={exam.prediction} weak={exam.weak_skills} plan={exam.plan} passPercent={exam.pass_percent} />

        {exam.history.length > 0 && (
          <section aria-labelledby="exam-history">
            <h2 id="exam-history" style={{ fontSize: '1.1rem', margin: '0 0 0.5rem' }}>{t('historyTitle')}</h2>
            <ul style={{ paddingInlineStart: '1.1rem', display: 'grid', gap: 4 }}>
              {exam.history.map((h) => (
                <li key={h.id}>
                  <Link href={`/exams/attempts/${h.id}/result`}>
                    {h.submitted_at ? format.dateTime(new Date(h.submitted_at), { dateStyle: 'medium', timeStyle: 'short' }) : ''}
                  </Link>{' '}
                  {t('score', { correct: h.correct ?? 0, total: h.total ?? 0, percent: Math.round(h.percent ?? 0) })}
                  {h.status === 'expired' ? ` (${t('timeRanOut')})` : ''}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </PageTemplate>
  );
}
