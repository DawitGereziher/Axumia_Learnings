'use client';

// How a quiz is going, for its instructor (checklist part 19): pass rate, average score and how
// often each question is answered right, so an unclear or too-hard question stands out.

import React, { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { authFetch } from '@/lib/auth';

interface Results {
  pass_score: number;
  attempts: number;
  learners: number;
  learners_passed: number;
  average_score: number | null;
  average_best_score: number | null;
  average_time_s: number | null;
  questions: { id: string; question: string; type: string; answered: number; percent_correct: number | null }[];
  recent: { id: string; learner: string | null; attempt_number: number; status: string; score: number | null; passed: boolean | null; submitted_at: string | null }[];
}

/** Below this share of right answers a question is worth a second look. */
const HARD = 40;

export default function QuizResults({ quizId }: { quizId: string }) {
  const t = useTranslations('ui.quizResults');
  const format = useFormatter();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Results | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (!next || data) return;
    setLoading(true);
    setError('');
    try {
      const res = await authFetch(`/api/quizzes/${quizId}/results`);
      if (!res.ok) throw new Error();
      setData(await res.json());
    } catch {
      setError(t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }

  const card: React.CSSProperties = { background: 'var(--overlay-1)', border: '1px solid var(--card-border)', borderRadius: 12, padding: '0.9rem 1rem' };

  return (
    <section aria-labelledby={`quiz-results-${quizId}`} style={{ marginTop: '1.5rem' }}>
      <button type="button" className="btn-secondary" aria-expanded={open} aria-controls={`quiz-results-body-${quizId}`} onClick={toggle} id={`quiz-results-${quizId}`}>
        {open ? t('hide') : t('show')}
      </button>
      {open && (
        <div id={`quiz-results-body-${quizId}`} style={{ marginTop: '1rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {loading && <p role="status" style={{ color: 'var(--text-muted)' }}>{t('loading')}</p>}
          {error && <p role="alert" style={{ color: 'var(--error)' }}>{error}</p>}
          {data && data.attempts === 0 && <p style={{ color: 'var(--text-muted)' }}>{t('none')}</p>}
          {data && data.attempts > 0 && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '0.75rem' }}>
                <div style={card}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('passed')}</div>
                  <div style={{ fontSize: '1.3rem', fontWeight: 800 }}>{data.learners_passed} / {data.learners}</div>
                </div>
                <div style={card}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('averageScore')}</div>
                  <div style={{ fontSize: '1.3rem', fontWeight: 800 }}>{data.average_score ?? '—'}%</div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{t('passMark', { score: data.pass_score })}</div>
                </div>
                <div style={card}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('attempts')}</div>
                  <div style={{ fontSize: '1.3rem', fontWeight: 800 }}>{data.attempts}</div>
                </div>
                {data.average_time_s != null && (
                  <div style={card}>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('averageTime')}</div>
                    <div style={{ fontSize: '1.3rem', fontWeight: 800 }}>{t('minutes', { minutes: Math.max(1, Math.round(data.average_time_s / 60)) })}</div>
                  </div>
                )}
              </div>

              <div>
                <h4 style={{ fontSize: '0.85rem', fontWeight: 700, margin: '0 0 0.5rem' }}>{t('byQuestion')}</h4>
                <ol style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {data.questions.map((q, i) => {
                    const pct = q.percent_correct;
                    const hard = pct != null && pct < HARD && q.answered >= 5;
                    return (
                      <li key={q.id} style={{ ...card, padding: '0.6rem 0.8rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', fontSize: '0.85rem' }}>
                          <span style={{ minWidth: 0 }}>{i + 1}. {q.question}</span>
                          <strong style={{ flexShrink: 0, color: hard ? 'var(--warning)' : 'var(--text-primary)' }}>
                            {pct == null ? '—' : `${pct}%`}
                          </strong>
                        </div>
                        <div aria-hidden="true" style={{ height: 6, background: 'var(--overlay-2)', borderRadius: 3, marginTop: 6, overflow: 'hidden' }}>
                          <div style={{ width: `${pct ?? 0}%`, height: '100%', background: hard ? 'var(--warning)' : 'var(--success)' }} />
                        </div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: 4 }}>
                          {t('answeredBy', { count: q.answered })}{hard ? ` · ${t('worthALook')}` : ''}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>

              <div>
                <h4 style={{ fontSize: '0.85rem', fontWeight: 700, margin: '0 0 0.5rem' }}>{t('recent')}</h4>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                    <thead>
                      <tr style={{ textAlign: 'start', color: 'var(--text-muted)' }}>
                        <th scope="col" style={{ textAlign: 'start', padding: '0.3rem' }}>{t('learner')}</th>
                        <th scope="col" style={{ textAlign: 'start', padding: '0.3rem' }}>{t('attempt')}</th>
                        <th scope="col" style={{ textAlign: 'start', padding: '0.3rem' }}>{t('score')}</th>
                        <th scope="col" style={{ textAlign: 'start', padding: '0.3rem' }}>{t('when')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.recent.slice(0, 20).map((a) => (
                        <tr key={a.id} style={{ borderTop: '1px solid var(--card-border)' }}>
                          <td style={{ padding: '0.3rem' }}>{a.learner ?? t('aLearner')}</td>
                          <td style={{ padding: '0.3rem' }}>{a.attempt_number}</td>
                          <td style={{ padding: '0.3rem', color: a.passed ? 'var(--success)' : 'var(--text-secondary)' }}>
                            {a.status === 'expired' ? t('timedOut') : `${a.score ?? 0}%`}
                          </td>
                          <td style={{ padding: '0.3rem' }}>{a.submitted_at ? format.dateTime(new Date(a.submitted_at), { dateStyle: 'medium', timeStyle: 'short' }) : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
