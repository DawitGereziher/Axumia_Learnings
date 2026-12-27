'use client';

import React, { useCallback, useEffect, useId, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { ThumbsUp, CheckCircle2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';
import { responseError } from '@/lib/http';

interface QaUser { first_name: string | null; last_name: string | null; role?: string }
interface QaAnswer { id: string; user_id: string; answer: string; is_accepted: boolean; created_at: string; user?: QaUser }
interface QaQuestion {
  id: string; user_id: string; title: string; details: string; upvotes: number; created_at: string;
  viewer_upvoted?: boolean; user?: QaUser; answers?: QaAnswer[];
}

const name = (u?: QaUser) => [u?.first_name, u?.last_name].filter(Boolean).join(' ').trim();

/**
 * Lesson Q&A (L-06): GET/POST /api/courses/lessons/:lessonId/questions,
 * POST /api/courses/questions/:questionId/answers, PATCH /api/courses/answers/:answerId/accept,
 * POST /api/courses/questions/:questionId/upvote (toggle, one vote per person).
 */
export default function LessonQA({ lessonId, instructorUserId }: { lessonId: string; instructorUserId?: string | null }) {
  const t = useTranslations('learn.qa');
  const format = useFormatter();
  const { user } = useAuth();
  const formId = useId();
  const [questions, setQuestions] = useState<QaQuestion[] | null>(null);
  const [error, setError] = useState('');
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [posting, setPosting] = useState(false);
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await authFetch(`/api/courses/lessons/${lessonId}/questions`);
      if (!res.ok) {
        setError(await responseError(res, t('loadFailed')));
        setQuestions([]);
        return;
      }
      setQuestions(await res.json());
    } catch {
      setError(t('loadFailed'));
      setQuestions([]);
    }
  }, [lessonId, t]);

  useEffect(() => {
    queueMicrotask(() => {
      setQuestions(null);
      setError('');
      void load();
    });
  }, [load]);

  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !details.trim()) return;
    setPosting(true);
    setError('');
    try {
      const res = await authFetch(`/api/courses/lessons/${lessonId}/questions`, {
        method: 'POST',
        body: JSON.stringify({ title: title.trim(), details: details.trim() }),
      });
      if (!res.ok) {
        setError(await responseError(res, t('postFailed')));
        return;
      }
      setTitle('');
      setDetails('');
      await load();
    } catch {
      setError(t('postFailed'));
    } finally {
      setPosting(false);
    }
  };

  const answer = async (q: QaQuestion) => {
    const text = (answerDrafts[q.id] || '').trim();
    if (!text) return;
    setBusyId(q.id);
    setError('');
    try {
      const res = await authFetch(`/api/courses/questions/${q.id}/answers`, { method: 'POST', body: JSON.stringify({ answer: text }) });
      if (!res.ok) {
        setError(await responseError(res, t('postFailed')));
        return;
      }
      setAnswerDrafts((d) => ({ ...d, [q.id]: '' }));
      await load();
    } catch {
      setError(t('postFailed'));
    } finally {
      setBusyId(null);
    }
  };

  const upvote = async (q: QaQuestion) => {
    setBusyId(q.id);
    setError('');
    try {
      const res = await authFetch(`/api/courses/questions/${q.id}/upvote`, { method: 'POST' });
      if (!res.ok) {
        setError(await responseError(res, t('voteFailed')));
        return;
      }
      const r: { upvoted: boolean; upvotes: number } = await res.json();
      setQuestions((list) => list?.map((x) => (x.id === q.id ? { ...x, upvotes: r.upvotes, viewer_upvoted: r.upvoted } : x)) ?? null);
    } catch {
      setError(t('voteFailed'));
    } finally {
      setBusyId(null);
    }
  };

  const accept = async (q: QaQuestion, a: QaAnswer) => {
    setBusyId(a.id);
    setError('');
    try {
      const res = await authFetch(`/api/courses/answers/${a.id}/accept`, { method: 'PATCH' });
      if (!res.ok) {
        setError(await responseError(res, t('acceptFailed')));
        return;
      }
      await load();
    } catch {
      setError(t('acceptFailed'));
    } finally {
      setBusyId(null);
    }
  };

  const box: React.CSSProperties = { background: 'var(--overlay-1)', border: '1px solid var(--card-border)', borderRadius: 12, padding: '0.9rem 1rem' };
  const input: React.CSSProperties = { width: '100%', background: 'var(--bg-surface)', border: '1px solid var(--card-border)', borderRadius: 8, color: 'var(--text-primary)', padding: '0.55rem 0.75rem', fontSize: '0.85rem', boxSizing: 'border-box' };
  const btn: React.CSSProperties = { background: '#fde047', color: '#0c3b2e', border: 'none', borderRadius: 8, padding: '0.5rem 1rem', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer' };

  return (
    <div style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem', color: 'var(--text-primary)' }}>
      <form onSubmit={ask} style={{ ...box, display: 'flex', flexDirection: 'column', gap: '0.6rem' }} aria-labelledby={`${formId}-h`}>
        <h3 id={`${formId}-h`} style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700 }}>{t('askTitle')}</h3>
        <label htmlFor={`${formId}-title`} style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{t('questionTitle')}</label>
        <input id={`${formId}-title`} style={input} value={title} maxLength={200} required onChange={(e) => setTitle(e.target.value)} />
        <label htmlFor={`${formId}-details`} style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{t('questionDetails')}</label>
        <textarea id={`${formId}-details`} style={input} rows={3} value={details} required onChange={(e) => setDetails(e.target.value)} />
        <div><button type="submit" style={btn} disabled={posting}>{posting ? t('posting') : t('post')}</button></div>
      </form>

      {error && <p role="alert" style={{ color: 'var(--error)', fontSize: '0.85rem', margin: 0 }}>{error}</p>}

      {questions === null ? (
        <p role="status" style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>{t('loading')}</p>
      ) : questions.length === 0 ? (
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', textAlign: 'center' }}>{t('empty')}</p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {questions.map((q) => {
            const canAccept = !!user && (user.id === q.user_id || (!!instructorUserId && user.id === instructorUserId));
            return (
              <li key={q.id} style={box}>
                <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
                  <button
                    type="button"
                    onClick={() => upvote(q)}
                    disabled={busyId === q.id || !user}
                    aria-pressed={!!q.viewer_upvoted}
                    aria-label={t('upvote', { count: q.upvotes })}
                    style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, background: q.viewer_upvoted ? 'rgba(253,224,71,0.15)' : 'transparent', border: '1px solid var(--card-border)', borderRadius: 8, color: q.viewer_upvoted ? 'var(--highlight-text)' : 'var(--text-secondary)', padding: '0.35rem 0.5rem', cursor: 'pointer', minWidth: 44 }}
                  >
                    <ThumbsUp size={14} aria-hidden="true" />
                    <span aria-hidden="true" style={{ fontSize: '0.75rem' }}>{q.upvotes}</span>
                  </button>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <h4 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 700 }}>{q.title}</h4>
                    <p style={{ margin: '0.3rem 0', fontSize: '0.85rem', color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>{q.details}</p>
                    <p style={{ margin: 0, fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                      {t('askedBy', { name: name(q.user) || t('learner'), date: format.dateTime(new Date(q.created_at), { dateStyle: 'medium' }) })}
                    </p>
                    {(q.answers ?? []).length > 0 && (
                      <ul style={{ listStyle: 'none', margin: '0.75rem 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                        {(q.answers ?? []).map((a) => (
                          <li key={a.id} style={{ borderInlineStart: `3px solid ${a.is_accepted ? '#34d399' : 'rgba(255,255,255,0.1)'}`, paddingInlineStart: '0.75rem' }}>
                            {a.is_accepted && (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--success)', fontSize: '0.72rem', fontWeight: 700 }}>
                                <CheckCircle2 size={12} aria-hidden="true" /> {t('accepted')}
                              </span>
                            )}
                            <p style={{ margin: '0.15rem 0', fontSize: '0.84rem', whiteSpace: 'pre-wrap' }}>{a.answer}</p>
                            <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
                              <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                                {name(a.user) || t('learner')}{a.user?.role === 'instructor' ? ` · ${t('instructor')}` : ''}
                              </span>
                              {canAccept && !a.is_accepted && (
                                <button type="button" onClick={() => accept(q, a)} disabled={busyId === a.id}
                                  style={{ background: 'none', border: 'none', color: 'var(--success)', fontSize: '0.75rem', cursor: 'pointer', textDecoration: 'underline', padding: 0 }}>
                                  {t('markAccepted')}
                                </button>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                    {user && (
                      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem' }}>
                        <label htmlFor={`${formId}-a-${q.id}`} className="sr-only">{t('yourAnswer')}</label>
                        <input
                          id={`${formId}-a-${q.id}`}
                          style={input}
                          placeholder={t('yourAnswer')}
                          value={answerDrafts[q.id] || ''}
                          onChange={(e) => setAnswerDrafts((d) => ({ ...d, [q.id]: e.target.value }))}
                        />
                        <button type="button" style={btn} disabled={busyId === q.id || !(answerDrafts[q.id] || '').trim()} onClick={() => answer(q)}>
                          {t('reply')}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
