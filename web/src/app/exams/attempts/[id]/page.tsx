'use client';

// The timed mock exam (phase C, docs/EXAMS.md). The server keeps the clock; answers are saved
// as they are given (and kept on the device too, in case the connection drops).

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Clock } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';

interface Question { id: string; type: string; stem: string; options: string[] }
interface Sitting {
  id: string;
  status: string;
  finished: boolean;
  title?: string;
  title_am?: string | null;
  seconds_left?: number;
  questions?: Question[];
  answers?: Record<string, string>;
}

const storeKey = (id: string) => `axumia.exam.${id}`;

function clock(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `${h > 0 ? `${h}:` : ''}${String(m).padStart(h > 0 ? 2 : 1, '0')}:${String(s).padStart(2, '0')}`;
}

export default function ExamSittingPage() {
  const t = useTranslations('exams');
  const locale = useLocale();
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const { user, isLoading: authLoading } = useAuth();
  const [sitting, setSitting] = useState<Sitting | null>(null);
  const [failed, setFailed] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [index, setIndex] = useState(0);
  const [left, setLeft] = useState(0);
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved' | 'offline'>('idle');
  const [submitting, setSubmitting] = useState(false);
  const pending = useRef<Record<string, string>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!authLoading && !user) router.push(`/login?redirect=${encodeURIComponent(`/exams/attempts/${id}`)}`);
  }, [authLoading, user, router, id]);

  useEffect(() => {
    if (!user) return;
    authFetch(`/api/exams/attempts/${id}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then((s: Sitting) => {
        if (s.finished) { router.replace(`/exams/attempts/${id}/result`); return; }
        let local: Record<string, string> = {};
        try { local = JSON.parse(localStorage.getItem(storeKey(id)) ?? '{}'); } catch { local = {}; }
        const merged = { ...(s.answers ?? {}), ...local };
        pending.current = Object.fromEntries(Object.entries(local).filter(([k, v]) => s.answers?.[k] !== v));
        setAnswers(merged);
        setLeft(s.seconds_left ?? 0);
        setSitting(s);
      })
      .catch(() => setFailed(true));
  }, [user, id, router]);

  const flush = useCallback(async () => {
    const batch = pending.current;
    if (Object.keys(batch).length === 0) return true;
    pending.current = {};
    setSaving('saving');
    try {
      const res = await authFetch(`/api/exams/attempts/${id}/answers`, { method: 'PUT', body: JSON.stringify({ answers: batch }) });
      if (res.status === 409) { router.replace(`/exams/attempts/${id}/result`); return false; }
      if (!res.ok) throw new Error('save');
      setSaving('saved');
      return true;
    } catch {
      pending.current = { ...batch, ...pending.current };
      setSaving('offline');
      return false;
    }
  }, [id, router]);

  const submit = useCallback(async (auto = false) => {
    if (submitting) return;
    if (!auto && !window.confirm(t('submitConfirm'))) return;
    setSubmitting(true);
    try {
      const res = await authFetch(`/api/exams/attempts/${id}/submit`, { method: 'POST', body: JSON.stringify({ answers: { ...answers } }) });
      if (res.ok || res.status === 409) {
        localStorage.removeItem(storeKey(id));
        router.replace(`/exams/attempts/${id}/result`);
        return;
      }
      setSaving('offline');
    } catch {
      setSaving('offline');
    } finally {
      setSubmitting(false);
    }
  }, [answers, id, router, submitting, t]);

  // Count down; hand in when the time is up
  useEffect(() => {
    if (!sitting) return;
    const tick = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(tick);
  }, [sitting]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hands the exam in when the server's time is up
    if (sitting && left === 0 && !submitting) void submit(true);
  }, [left, sitting, submitting, submit]);

  const choose = (qid: string, value: string) => {
    setAnswers((a) => {
      const next = { ...a, [qid]: value };
      try { localStorage.setItem(storeKey(id), JSON.stringify(next)); } catch { /* storage full or off */ }
      return next;
    });
    pending.current[qid] = value;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void flush(); }, 800);
  };

  if (authLoading || (!sitting && !failed)) return <PageTemplate><LoadingState /></PageTemplate>;
  if (failed || !sitting || !sitting.questions) return <PageTemplate><ErrorState /></PageTemplate>;

  const qs = sitting.questions;
  const q = qs[index];
  const answered = qs.filter((x) => answers[x.id]).length;
  const options = q.type === 'true_false' && q.options.length === 0 ? [t('true'), t('false')] : q.options;
  const low = left < 300;

  return (
    <PageTemplate>
      <div style={{ maxWidth: 860, margin: '0 auto', padding: '1.5rem 1rem' }}>
        <div style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--bg-surface)', borderBottom: '1px solid var(--card-border)', padding: '0.6rem 0', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h1 style={{ fontSize: '1.05rem', margin: 0, flex: 1 }}>{(locale === 'am' && sitting.title_am) || sitting.title}</h1>
          <span role="timer" aria-label={t('timeLeft')} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 800, color: low ? 'var(--error)' : 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>
            <Clock aria-hidden="true" size={16} /> {clock(left)}
          </span>
          <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{t('answeredCount', { answered, total: qs.length })}</span>
          <span aria-live="polite" style={{ fontSize: '0.8rem', color: saving === 'offline' ? 'var(--warning)' : 'var(--text-muted)' }}>
            {saving === 'saving' ? t('saving') : saving === 'saved' ? t('saved') : saving === 'offline' ? t('savedOnDevice') : ''}
          </span>
        </div>
        {low && <p role="alert" style={{ color: 'var(--error)', margin: '0 0 0.75rem' }}>{t('fiveMinutes')}</p>}

        <fieldset style={{ border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.25rem', margin: '0 0 1rem', background: 'var(--card-bg)' }}>
          <legend style={{ padding: '0 0.4rem', fontWeight: 700 }}>{t('questionOf', { n: index + 1, total: qs.length })}</legend>
          <p style={{ margin: '0 0 1rem', fontSize: '1.05rem', whiteSpace: 'pre-wrap' }}>{q.stem}</p>
          {q.type === 'text' ? (
            <label style={{ display: 'grid', gap: 6 }}>
              {t('yourAnswer')}
              <input value={answers[q.id] ?? ''} onChange={(e) => choose(q.id, e.target.value)} maxLength={500}
                style={{ padding: '0.55rem 0.7rem', borderRadius: 8, border: '1px solid var(--card-border)', background: 'var(--bg-surface)', color: 'var(--text-primary)' }} />
            </label>
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              {options.map((o, i) => (
                <label key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '0.6rem 0.75rem', borderRadius: 10, border: '1px solid var(--card-border)', background: answers[q.id] === String(i) ? 'var(--overlay-1)' : 'transparent', cursor: 'pointer' }}>
                  <input type="radio" name={`q-${q.id}`} checked={answers[q.id] === String(i)} onChange={() => choose(q.id, String(i))} />
                  <span>{o}</span>
                </label>
              ))}
            </div>
          )}
        </fieldset>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: '1rem' }}>
          <button type="button" className="btn-ghost" disabled={index === 0} onClick={() => setIndex((i) => i - 1)}>{t('previous')}</button>
          <button type="button" className="btn-ghost" disabled={index === qs.length - 1} onClick={() => setIndex((i) => i + 1)}>{t('next')}</button>
          <span style={{ flex: 1 }} />
          <button type="button" className="btn-primary" disabled={submitting} onClick={() => submit(false)}>{submitting ? t('handingIn') : t('handIn')}</button>
        </div>

        <nav aria-label={t('questionList')}>
          <ol style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {qs.map((x, i) => (
              <li key={x.id}>
                <button type="button" onClick={() => setIndex(i)} aria-current={i === index ? 'step' : undefined}
                  aria-label={t('goToQuestion', { n: i + 1, state: answers[x.id] ? t('answered') : t('notAnswered') })}
                  style={{ width: 38, height: 38, borderRadius: 8, border: i === index ? '2px solid var(--text-primary)' : '1px solid var(--card-border)', background: answers[x.id] ? 'var(--overlay-1)' : 'transparent', color: 'var(--text-primary)', cursor: 'pointer', fontWeight: 600 }}>
                  {i + 1}
                </button>
              </li>
            ))}
          </ol>
        </nav>
      </div>
    </PageTemplate>
  );
}
