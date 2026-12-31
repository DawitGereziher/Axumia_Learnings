'use client';

// A peer-reviewed assignment (phase E): hand in work, review classmates' work against the
// rubric (names hidden both ways), and see the reviews of your own.

import React, { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';

interface Criterion { criterion: string; max: number }
interface Work {
  assignment: { id: string; title: string; instructions: string; due_at: string; rubric: Criterion[]; reviews_per_submission: number };
  submission: { id: string; body: string; submitted_at: string } | null;
  reviews: { scores: Record<string, number> | null; comment: string | null; done_at: string | null }[];
  average: Record<string, number>;
}
interface ToReview { id: string; body: string; assignment: { rubric: Criterion[] } }

const card: React.CSSProperties = {
  background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.25rem', marginBottom: '1rem',
};
const field: React.CSSProperties = {
  padding: '0.55rem 0.7rem', borderRadius: 8, border: '1px solid var(--card-border)', background: 'var(--bg-surface)', color: 'var(--text-primary)', font: 'inherit',
};

export default function AssignmentPage() {
  const t = useTranslations('cohorts');
  const format = useFormatter();
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const { user, isLoading: authLoading } = useAuth();
  const [w, setW] = useState<Work | null>(null);
  const [failed, setFailed] = useState(false);
  const [body, setBody] = useState('');
  const [review, setReview] = useState<ToReview | null | undefined>(undefined);
  const [scores, setScores] = useState<Record<string, string>>({});
  const [comment, setComment] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!authLoading && !user) router.push(`/login?redirect=${encodeURIComponent(`/cohorts/assignments/${id}`)}`);
  }, [authLoading, user, router, id]);

  const load = useCallback(() => {
    authFetch(`/api/cohorts/assignments/${id}/mine`).then((r) => (r.ok ? r.json() : Promise.reject(r))).then((d: Work) => {
      setW(d);
      setBody(d.submission?.body ?? '');
    }).catch(() => setFailed(true));
  }, [id]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads this page's data from the API
  useEffect(() => { if (user) load(); }, [user, load]);

  const handIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch(`/api/cohorts/assignments/${id}/submission`, { method: 'PUT', body: JSON.stringify({ body }) });
    const j = await res.json().catch(() => ({}));
    setNotice(res.ok ? (j.late ? t('handedInLate') : t('handedInOk')) : typeof j?.message === 'string' ? j.message : t('failed'));
    if (res.ok) load();
  };

  const next = async () => {
    setNotice('');
    const res = await authFetch(`/api/cohorts/assignments/${id}/review-next`, { method: 'POST' });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { setNotice(typeof j?.message === 'string' ? j.message : t('failed')); return; }
    setReview(j.review);
    setScores({});
    setComment('');
  };

  const sendReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!review) return;
    const res = await authFetch(`/api/cohorts/reviews/${review.id}`, {
      method: 'PUT',
      body: JSON.stringify({ scores: Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, Number(v)])), comment }),
    });
    const j = await res.json().catch(() => ({}));
    if (res.ok) { setReview(undefined); setNotice(t('reviewSent')); } else setNotice(typeof j?.message === 'string' ? j.message : t('failed'));
  };

  if (authLoading || (!w && !failed)) return <PageTemplate><LoadingState /></PageTemplate>;
  if (failed || !w) return <PageTemplate><ErrorState /></PageTemplate>;
  const a = w.assignment;
  const reviewed = w.reviews.length > 0;

  return (
    <PageTemplate>
      <div style={{ maxWidth: 820, margin: '0 auto', padding: '2rem 1rem' }}>
        <h1 style={{ fontSize: '1.5rem', margin: '0 0 0.25rem' }}>{a.title}</h1>
        <p style={{ color: 'var(--text-secondary)', margin: '0 0 0.75rem' }}>{t('due', { when: format.dateTime(new Date(a.due_at), { dateStyle: 'medium', timeStyle: 'short' }) })}</p>
        <p style={{ whiteSpace: 'pre-wrap', margin: '0 0 0.75rem' }}>{a.instructions}</p>
        <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', margin: '0 0 1rem' }}>
          {t('rubric')}: {a.rubric.map((c) => `${c.criterion} (${t('outOf', { max: c.max })})`).join(', ')}
        </p>
        {notice && <p role="status">{notice}</p>}

        <section style={card} aria-labelledby="a-mine">
          <h2 id="a-mine" style={{ margin: '0 0 0.5rem', fontSize: '1.1rem' }}>{t('yourWork')}</h2>
          <form onSubmit={handIn} style={{ display: 'grid', gap: 8 }}>
            <label style={{ display: 'grid', gap: 6 }}>
              <span className="sr-only">{t('yourWork')}</span>
              <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={8} maxLength={10000} disabled={reviewed} style={field} />
            </label>
            {!reviewed && <div><button type="submit" className="btn-primary" disabled={body.trim().length < 20}>{w.submission ? t('update') : t('handIn')}</button></div>}
          </form>
          {reviewed && (
            <>
              <h3 style={{ margin: '1rem 0 0.4rem', fontSize: '1rem' }}>{t('reviewsOfYours')}</h3>
              <p style={{ margin: '0 0 0.4rem' }}>{a.rubric.map((c) => `${c.criterion}: ${w.average[c.criterion] ?? '–'} / ${c.max}`).join(' · ')}</p>
              <ul style={{ paddingInlineStart: '1.1rem', margin: 0 }}>
                {w.reviews.filter((r) => r.comment).map((r, i) => <li key={i} style={{ whiteSpace: 'pre-wrap' }}>{r.comment}</li>)}
              </ul>
            </>
          )}
        </section>

        <section style={card} aria-labelledby="a-review">
          <h2 id="a-review" style={{ margin: '0 0 0.5rem', fontSize: '1.1rem' }}>{t('reviewTitle')}</h2>
          <p style={{ margin: '0 0 0.75rem', color: 'var(--text-secondary)' }}>{t('reviewIntro', { count: a.reviews_per_submission })}</p>
          {review === undefined && <button type="button" className="btn-primary" disabled={!w.submission} onClick={next}>{t('reviewNext')}</button>}
          {review === null && <p style={{ margin: 0 }}>{t('nothingToReview')}</p>}
          {review && (
            <form onSubmit={sendReview} style={{ display: 'grid', gap: 10 }}>
              <blockquote style={{ margin: 0, padding: '0.75rem 1rem', borderInlineStart: '3px solid var(--card-border)', whiteSpace: 'pre-wrap' }}>{review.body}</blockquote>
              {review.assignment.rubric.map((c) => (
                <label key={c.criterion} style={{ display: 'grid', gap: 4 }}>
                  {c.criterion} ({t('outOf', { max: c.max })})
                  <input type="number" min={0} max={c.max} step={1} required value={scores[c.criterion] ?? ''} onChange={(e) => setScores((s) => ({ ...s, [c.criterion]: e.target.value }))} style={{ ...field, maxWidth: 120 }} />
                </label>
              ))}
              <label style={{ display: 'grid', gap: 4 }}>
                {t('comment')}
                <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={3} maxLength={2000} style={field} />
              </label>
              <div><button type="submit" className="btn-primary">{t('sendReview')}</button></div>
            </form>
          )}
        </section>
      </div>
    </PageTemplate>
  );
}
