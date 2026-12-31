'use client';

import React, { useCallback, useEffect, useId, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { ThumbsUp, CheckCircle2, EyeOff } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';
import { responseError } from '@/lib/http';

interface QaUser { first_name: string | null; last_name: string | null; role?: string }
interface QaAnswer {
  id: string; user_id: string; answer: string; is_accepted: boolean; created_at: string; user?: QaUser;
  is_hidden?: boolean; edited_at?: string | null;
}
interface QaQuestion {
  id: string; user_id: string; title: string; details: string; upvotes: number; created_at: string;
  viewer_upvoted?: boolean; viewer_is_staff?: boolean; user?: QaUser; answers?: QaAnswer[];
  is_hidden?: boolean; edited_at?: string | null; lesson?: { id: string; title: string } | null;
}

type View = 'lesson' | 'all' | 'unanswered' | 'mine';

const name = (u?: QaUser) => [u?.first_name, u?.last_name].filter(Boolean).join(' ').trim();

/**
 * Lesson and course Q&A (L-06, checklist part 23). The lesson view lists this lesson's
 * questions; the course views list the whole course's, 20 at a time. Authors edit and delete
 * their own posts; the course's instructor and admins also hide posts and pick best answers.
 */
export default function LessonQA({
  lessonId,
  courseId,
  instructorUserId,
}: {
  lessonId: string;
  courseId?: string | null;
  instructorUserId?: string | null;
}) {
  const t = useTranslations('learn.qa');
  const format = useFormatter();
  const { user } = useAuth();
  const formId = useId();
  const [view, setView] = useState<View>('lesson');
  const [questions, setQuestions] = useState<QaQuestion[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [staff, setStaff] = useState(false);
  const [error, setError] = useState('');
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [aboutLesson, setAboutLesson] = useState(true);
  const [posting, setPosting] = useState(false);
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<{ kind: 'question' | 'answer'; id: string; title?: string; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async (nextPage = 1) => {
    try {
      const url = view === 'lesson' || !courseId
        ? `/api/courses/lessons/${lessonId}/questions`
        : `/api/courses/${courseId}/questions?scope=${view}&page=${nextPage}`;
      const res = await authFetch(url);
      if (!res.ok) {
        setError(res.status === 403 ? t('enrolToSee') : await responseError(res, t('loadFailed')));
        setQuestions([]);
        return;
      }
      const data = await res.json();
      if (Array.isArray(data)) {
        setQuestions(data);
        setTotal(data.length);
        setStaff(Boolean(data[0]?.viewer_is_staff) || (!!user && user.id === instructorUserId));
      } else {
        setQuestions((prev) => (nextPage > 1 && prev ? [...prev, ...data.questions] : data.questions));
        setTotal(data.total);
        setStaff(Boolean(data.viewer_is_staff));
      }
      setPage(nextPage);
    } catch {
      setError(t('loadFailed'));
      setQuestions([]);
    }
  }, [lessonId, courseId, view, t, user, instructorUserId]);

  useEffect(() => {
    queueMicrotask(() => {
      setQuestions(null);
      setError('');
      void load(1);
    });
  }, [load]);

  /** Runs one change, then reloads what is shown. */
  const run = async (id: string, fn: () => Promise<Response>, failed: string) => {
    setBusyId(id);
    setError('');
    try {
      const res = await fn();
      if (!res.ok) { setError(await responseError(res, failed)); return false; }
      await load(1);
      return true;
    } catch {
      setError(failed);
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !details.trim()) return;
    setPosting(true);
    const body = { title: title.trim(), details: details.trim() };
    const toLesson = view === 'lesson' || aboutLesson || !courseId;
    const ok = await run('ask', () => authFetch(
      toLesson ? `/api/courses/lessons/${lessonId}/questions` : `/api/courses/${courseId}/questions`,
      { method: 'POST', body: JSON.stringify(body) },
    ), t('postFailed'));
    setPosting(false);
    if (ok) { setTitle(''); setDetails(''); }
  };

  const answer = async (q: QaQuestion) => {
    const text = (answerDrafts[q.id] || '').trim();
    if (!text) return;
    const ok = await run(q.id, () => authFetch(`/api/courses/questions/${q.id}/answers`, { method: 'POST', body: JSON.stringify({ answer: text }) }), t('postFailed'));
    if (ok) setAnswerDrafts((d) => ({ ...d, [q.id]: '' }));
  };

  const upvote = async (q: QaQuestion) => {
    setBusyId(q.id);
    setError('');
    try {
      const res = await authFetch(`/api/courses/questions/${q.id}/upvote`, { method: 'POST' });
      if (!res.ok) { setError(await responseError(res, t('voteFailed'))); return; }
      const r: { upvoted: boolean; upvotes: number } = await res.json();
      setQuestions((list) => list?.map((x) => (x.id === q.id ? { ...x, upvotes: r.upvotes, viewer_upvoted: r.upvoted } : x)) ?? null);
    } catch {
      setError(t('voteFailed'));
    } finally {
      setBusyId(null);
    }
  };

  const saveEdit = async () => {
    if (!editing || !editing.text.trim()) return;
    const ok = await run(editing.id, () => authFetch(
      editing.kind === 'question' ? `/api/courses/questions/${editing.id}` : `/api/courses/answers/${editing.id}`,
      {
        method: 'PATCH',
        body: JSON.stringify(editing.kind === 'question'
          ? { title: (editing.title ?? '').trim(), details: editing.text.trim() }
          : { answer: editing.text.trim() }),
      },
    ), t('saveFailed'));
    if (ok) setEditing(null);
  };

  const remove = (kind: 'question' | 'answer', id: string) => {
    if (!window.confirm(kind === 'question' ? t('deleteQuestionConfirm') : t('deleteAnswerConfirm'))) return;
    void run(id, () => authFetch(`/api/courses/${kind === 'question' ? 'questions' : 'answers'}/${id}`, { method: 'DELETE' }), t('deleteFailed'));
  };

  const toggleHidden = (kind: 'question' | 'answer', id: string, hidden: boolean) => {
    const reason = hidden ? window.prompt(t('hideReasonPrompt')) : '';
    if (hidden && reason === null) return;
    void run(id, () => authFetch(`/api/courses/${kind === 'question' ? 'questions' : 'answers'}/${id}/hidden`, {
      method: 'PATCH', body: JSON.stringify({ hidden, ...(reason ? { reason } : {}) }),
    }), t('saveFailed'));
  };

  const box: React.CSSProperties = { background: 'var(--overlay-1)', border: '1px solid var(--card-border)', borderRadius: 12, padding: '0.9rem 1rem' };
  const input: React.CSSProperties = { width: '100%', background: 'var(--bg-surface)', border: '1px solid var(--card-border)', borderRadius: 8, color: 'var(--text-primary)', padding: '0.55rem 0.75rem', fontSize: '0.85rem', boxSizing: 'border-box' };
  const btn: React.CSSProperties = { background: '#fde047', color: '#0c3b2e', border: 'none', borderRadius: 8, padding: '0.5rem 1rem', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer' };
  const link: React.CSSProperties = { background: 'none', border: 'none', color: 'var(--text-secondary)', fontSize: '0.75rem', cursor: 'pointer', textDecoration: 'underline', padding: 0 };
  const meta: React.CSSProperties = { fontSize: '0.72rem', color: 'var(--text-secondary)' };

  const hiddenBadge = (on?: boolean) => on ? (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--warning)', fontSize: '0.72rem', fontWeight: 700 }}>
      <EyeOff size={12} aria-hidden="true" /> {t('hidden')}
    </span>
  ) : null;

  const views: View[] = courseId ? ['lesson', 'all', 'unanswered', 'mine'] : ['lesson'];

  return (
    <div style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem', color: 'var(--text-primary)' }}>
      {views.length > 1 && (
        <div role="group" aria-label={t('showLabel')} style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          {views.map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              style={{ ...link, textDecoration: 'none', border: '1px solid var(--card-border)', borderRadius: 999, padding: '0.3rem 0.75rem', fontWeight: view === v ? 700 : 500, color: view === v ? 'var(--text-primary)' : 'var(--text-secondary)', background: view === v ? 'var(--overlay-2)' : 'transparent' }}
            >
              {t(`views.${v}`)}
            </button>
          ))}
        </div>
      )}

      {user && view !== 'unanswered' && (
        <form onSubmit={ask} style={{ ...box, display: 'flex', flexDirection: 'column', gap: '0.6rem' }} aria-labelledby={`${formId}-h`}>
          <h3 id={`${formId}-h`} style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700 }}>{t('askTitle')}</h3>
          <label htmlFor={`${formId}-title`} style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{t('questionTitle')}</label>
          <input id={`${formId}-title`} style={input} value={title} maxLength={200} required onChange={(e) => setTitle(e.target.value)} />
          <label htmlFor={`${formId}-details`} style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{t('questionDetails')}</label>
          <textarea id={`${formId}-details`} style={input} rows={3} maxLength={5000} value={details} required onChange={(e) => setDetails(e.target.value)} />
          {view !== 'lesson' && courseId && (
            <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              <input type="checkbox" checked={aboutLesson} onChange={(e) => setAboutLesson(e.target.checked)} />
              {t('aboutThisLesson')}
            </label>
          )}
          <div><button type="submit" style={btn} disabled={posting}>{posting ? t('posting') : t('post')}</button></div>
        </form>
      )}

      {error && <p role="alert" style={{ color: 'var(--error)', fontSize: '0.85rem', margin: 0 }}>{error}</p>}

      {questions === null ? (
        <p role="status" style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>{t('loading')}</p>
      ) : questions.length === 0 ? (
        !error && <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', textAlign: 'center' }}>{view === 'unanswered' ? t('noneUnanswered') : t('empty')}</p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {questions.map((q) => {
            const mine = !!user && user.id === q.user_id;
            const canAccept = mine || staff;
            const editingQ = editing?.kind === 'question' && editing.id === q.id;
            return (
              <li key={q.id} style={{ ...box, opacity: q.is_hidden ? 0.75 : 1 }}>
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
                    {hiddenBadge(q.is_hidden)}
                    {editingQ ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                        <label className="sr-only" htmlFor={`${formId}-eq-${q.id}`}>{t('questionTitle')}</label>
                        <input id={`${formId}-eq-${q.id}`} style={input} maxLength={200} value={editing.title ?? ''} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
                        <label className="sr-only" htmlFor={`${formId}-ed-${q.id}`}>{t('questionDetails')}</label>
                        <textarea id={`${formId}-ed-${q.id}`} style={input} rows={3} maxLength={5000} value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} />
                        <div style={{ display: 'flex', gap: '0.5rem' }}>
                          <button type="button" style={btn} onClick={saveEdit} disabled={busyId === q.id}>{t('save')}</button>
                          <button type="button" style={link} onClick={() => setEditing(null)}>{t('cancel')}</button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <h4 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 700 }}>{q.title}</h4>
                        <p style={{ margin: '0.3rem 0', fontSize: '0.85rem', color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>{q.details}</p>
                      </>
                    )}
                    <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
                      <span style={meta}>
                        {t('askedBy', { name: name(q.user) || t('learner'), date: format.dateTime(new Date(q.created_at), { dateStyle: 'medium' }) })}
                        {q.edited_at ? ` · ${t('edited')}` : ''}
                        {view !== 'lesson' ? ` · ${q.lesson?.title ?? t('generalQuestion')}` : ''}
                      </span>
                      {mine && !editingQ && <button type="button" style={link} onClick={() => setEditing({ kind: 'question', id: q.id, title: q.title, text: q.details })}>{t('edit')}</button>}
                      {(mine || staff) && <button type="button" style={link} onClick={() => remove('question', q.id)} disabled={busyId === q.id}>{t('delete')}</button>}
                      {staff && <button type="button" style={link} onClick={() => toggleHidden('question', q.id, !q.is_hidden)} disabled={busyId === q.id}>{q.is_hidden ? t('show') : t('hide')}</button>}
                    </div>
                    {(q.answers ?? []).length > 0 && (
                      <ul style={{ listStyle: 'none', margin: '0.75rem 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                        {(q.answers ?? []).map((a) => {
                          const ownAnswer = !!user && user.id === a.user_id;
                          const editingA = editing?.kind === 'answer' && editing.id === a.id;
                          return (
                            <li key={a.id} style={{ borderInlineStart: `3px solid ${a.is_accepted ? 'var(--success)' : 'var(--card-border)'}`, paddingInlineStart: '0.75rem', opacity: a.is_hidden ? 0.75 : 1 }}>
                              {a.is_accepted && (
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--success)', fontSize: '0.72rem', fontWeight: 700 }}>
                                  <CheckCircle2 size={12} aria-hidden="true" /> {t('accepted')}
                                </span>
                              )}
                              {hiddenBadge(a.is_hidden)}
                              {editingA ? (
                                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start' }}>
                                  <label className="sr-only" htmlFor={`${formId}-ea-${a.id}`}>{t('yourAnswer')}</label>
                                  <textarea id={`${formId}-ea-${a.id}`} style={input} rows={2} maxLength={5000} value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} />
                                  <button type="button" style={btn} onClick={saveEdit} disabled={busyId === a.id}>{t('save')}</button>
                                  <button type="button" style={link} onClick={() => setEditing(null)}>{t('cancel')}</button>
                                </div>
                              ) : (
                                <p style={{ margin: '0.15rem 0', fontSize: '0.84rem', whiteSpace: 'pre-wrap' }}>{a.answer}</p>
                              )}
                              <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
                                <span style={meta}>
                                  {name(a.user) || t('learner')}{a.user?.role === 'instructor' ? ` · ${t('instructor')}` : ''}{a.edited_at ? ` · ${t('edited')}` : ''}
                                </span>
                                {canAccept && (
                                  <button type="button" onClick={() => run(a.id, () => authFetch(`/api/courses/answers/${a.id}/accept`, { method: 'PATCH' }), t('acceptFailed'))} disabled={busyId === a.id}
                                    style={{ ...link, color: 'var(--success)' }}>
                                    {a.is_accepted ? t('unmarkAccepted') : t('markAccepted')}
                                  </button>
                                )}
                                {ownAnswer && !editingA && <button type="button" style={link} onClick={() => setEditing({ kind: 'answer', id: a.id, text: a.answer })}>{t('edit')}</button>}
                                {(ownAnswer || staff) && <button type="button" style={link} onClick={() => remove('answer', a.id)} disabled={busyId === a.id}>{t('delete')}</button>}
                                {staff && <button type="button" style={link} onClick={() => toggleHidden('answer', a.id, !a.is_hidden)} disabled={busyId === a.id}>{a.is_hidden ? t('show') : t('hide')}</button>}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    {user && !q.is_hidden && (
                      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem' }}>
                        <label htmlFor={`${formId}-a-${q.id}`} className="sr-only">{t('yourAnswer')}</label>
                        <input
                          id={`${formId}-a-${q.id}`}
                          style={input}
                          maxLength={5000}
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
      {view !== 'lesson' && questions && questions.length < total && (
        <button type="button" className="btn-ghost" onClick={() => load(page + 1)}>{t('loadMore')}</button>
      )}
    </div>
  );
}
