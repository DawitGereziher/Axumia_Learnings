'use client';

// One review, practice or placement session (phase A). Answers wait in this browser until the
// server has them, so a weak connection loses nothing.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { CheckCircle2, CloudOff, XCircle } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';
import {
  forgetSession,
  gradeLocally,
  keepSession,
  pendingCount,
  queueAnswer,
  skillName,
  storedSession,
  syncSession,
  type PracticeItem,
  type PracticeSession,
} from '@/lib/practice';

interface Feedback {
  is_correct: boolean | null;
  correct?: string;
  accepted_answers?: string[];
  explanation?: string | null;
}

interface PlacementDone {
  known_skill_ids?: string[];
  to_learn_skill_ids?: string[];
  skippable_lessons?: { id: string; title: string }[];
  answered?: number;
  correct?: number;
}

const card: React.CSSProperties = {
  background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.25rem',
};

function correctText(item: PracticeItem, fb: Feedback): string {
  if (fb.correct === undefined) return '';
  if (item.type === 'text') return fb.correct;
  return fb.correct
    .split(',')
    .map((i) => item.options[Number(i)] ?? i)
    .join(', ');
}

export default function PracticeSessionPage() {
  const t = useTranslations('pages.practiceSession');
  const locale = useLocale();
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const { user, isLoading: authLoading } = useAuth();

  const [session, setSession] = useState<PracticeSession | null>(null);
  const [failed, setFailed] = useState(false);
  const [fromDevice, setFromDevice] = useState(false);
  const [index, setIndex] = useState(0);
  const [choice, setChoice] = useState<string>('');
  const [picked, setPicked] = useState<number[]>([]);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(0);
  const [placementItem, setPlacementItem] = useState<PracticeItem | null>(null);
  const [placementDone, setPlacementDone] = useState<PlacementDone | null>(null);
  const [placementQueue, setPlacementQueue] = useState<{ next: PracticeItem | null; done: PlacementDone | null } | null>(null);
  const [score, setScore] = useState({ answered: 0, correct: 0 });
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!authLoading && !user) router.push(`/login?redirect=${encodeURIComponent(`/practice/${id}`)}`);
  }, [authLoading, user, router, id]);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const res = await authFetch(`/api/practice/sessions/${id}`);
      if (!res.ok) throw new Error(String(res.status));
      const s: PracticeSession = await res.json();
      // Answers made on this device that the server hasn't seen yet still count here
      const local = storedSession(id);
      if (local && s.kind !== 'placement') {
        for (const item of s.items) {
          const mine = local.items.find((i) => i.ref === item.ref);
          if (!item.answered && mine?.answered) item.answered = mine.answered;
        }
      }
      setSession(s);
      setFromDevice(false);
      setScore({ answered: s.answered, correct: s.correct });
      if (s.kind !== 'placement') {
        keepSession(s);
        const first = s.items.findIndex((i) => !i.answered);
        setIndex(first === -1 ? s.items.length : first);
      } else {
        const last = s.items[s.items.length - 1];
        setPlacementItem(last && !last.answered ? last : null);
        if (s.status === 'finished') setPlacementDone((s.result ?? {}) as PlacementDone);
      }
    } catch {
      const local = storedSession(id);
      if (local) {
        setSession(local);
        setFromDevice(true);
        const first = local.items.findIndex((i) => !i.answered);
        setIndex(first === -1 ? local.items.length : first);
        setScore({
          answered: local.items.filter((i) => i.answered).length,
          correct: local.items.filter((i) => i.answered?.is_correct).length,
        });
      } else {
        setFailed(true);
      }
    }
    setPending(pendingCount(id));
  }, [id]);

  useEffect(() => { if (user) void load(); }, [user, load]);

  // Try to send queued answers whenever the connection comes back
  useEffect(() => {
    const flush = async () => {
      await syncSession(id);
      setPending(pendingCount(id));
    };
    window.addEventListener('online', flush);
    const timer = window.setInterval(flush, 30_000);
    return () => {
      window.removeEventListener('online', flush);
      window.clearInterval(timer);
    };
  }, [id]);

  const item: PracticeItem | null = useMemo(() => {
    if (!session) return null;
    if (session.kind === 'placement') return placementItem;
    return session.items[index] ?? null;
  }, [session, index, placementItem]);

  useEffect(() => {
    setChoice('');
    setPicked([]);
    setFeedback(null);
    headingRef.current?.focus();
  }, [item?.ref]);

  const answerValue = (): string => {
    if (!item) return '';
    if (item.type === 'multiple_select') return [...picked].sort((a, b) => a - b).join(',');
    return choice;
  };

  const check = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || !item || feedback || busy) return;
    const answer = answerValue();
    if (!answer.trim()) return;
    setBusy(true);
    try {
      if (session.kind === 'placement') {
        const res = await authFetch(`/api/practice/sessions/${session.id}/placement-answer`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ref: item.ref, answer }),
        });
        if (!res.ok) throw new Error(String(res.status));
        const r = await res.json();
        setFeedback(r.feedback);
        setScore((s) => ({ answered: s.answered + 1, correct: s.correct + (r.feedback.is_correct ? 1 : 0) }));
        // The next question (or the result) shows after the learner reads the feedback
        setPlacementQueue({ next: r.next ?? null, done: r.done ?? null });
        return;
      }
      // Practice: queue first, so the answer is safe even if sending fails
      queueAnswer(session.id, item.ref, answer);
      const local = gradeLocally(item, answer);
      const synced = await syncSession(session.id);
      const mine = synced?.results.find((r) => r.ref === item.ref);
      if (mine) {
        setFeedback(mine);
        setScore({ answered: synced!.answered, correct: synced!.correct });
      } else {
        setFeedback({
          is_correct: local,
          correct: item.correct,
          accepted_answers: item.accepted_answers,
          explanation: item.explanation,
        });
        setScore((s) => ({ answered: s.answered + 1, correct: s.correct + (local ? 1 : 0) }));
      }
      setPending(pendingCount(session.id));
    } catch {
      setFeedback({ is_correct: null });
    } finally {
      setBusy(false);
    }
  };

  const goNext = () => {
    if (!session) return;
    if (session.kind === 'placement') {
      if (placementQueue?.done) setPlacementDone(placementQueue.done);
      setPlacementItem(placementQueue?.next ?? null);
      setPlacementQueue(null);
      return;
    }
    setIndex((i) => i + 1);
  };

  const finish = async () => {
    if (!session) return;
    setBusy(true);
    await syncSession(session.id);
    try {
      const res = await authFetch(`/api/practice/sessions/${session.id}/finish`, { method: 'POST' });
      if (res.ok) {
        const s: PracticeSession = await res.json();
        setSession(s);
        setScore({ answered: s.answered, correct: s.correct });
        forgetSession(session.id);
      }
    } finally {
      setBusy(false);
      setPending(pendingCount(session.id));
    }
  };

  if (authLoading || (!session && !failed)) return <PageTemplate><LoadingState /></PageTemplate>;
  if (failed || !session) {
    return (
      <PageTemplate>
        <div style={{ maxWidth: 720, margin: '0 auto', padding: '2rem 1rem' }}>
          <ErrorState onRetry={load} />
        </div>
      </PageTemplate>
    );
  }

  const title = t(`kind.${session.kind}`);
  const total = session.kind === 'placement' ? session.max_items : session.items.length;
  const done =
    session.kind === 'placement'
      ? !!placementDone || (session.status === 'finished' && !placementItem)
      : index >= session.items.length || session.status === 'finished';

  return (
    <PageTemplate>
      <div style={{ maxWidth: 720, margin: '0 auto', padding: '2rem 1rem 3rem' }}>
        <p style={{ margin: '0 0 0.4rem' }}>
          <Link href="/practice" style={{ color: 'var(--accent-text)', fontWeight: 700 }}>{t('back')}</Link>
        </p>
        <h1 ref={headingRef} tabIndex={-1} style={{ fontSize: 'clamp(1.4rem, 3vw, 1.8rem)', fontWeight: 800, margin: '0 0 0.75rem' }}>
          {title}
        </h1>

        {(fromDevice || pending > 0) && (
          <p role="status" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.88rem', color: 'var(--text-secondary)', margin: '0 0 0.75rem' }}>
            <CloudOff aria-hidden="true" size={16} />
            {fromDevice ? t('offlineMode') : t('pending', { count: pending })}
          </p>
        )}

        {!done && item && (
          <form onSubmit={check} style={card}>
            <p style={{ margin: '0 0 0.25rem', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              {t('progress', { n: Math.min(score.answered + (feedback ? 0 : 1), total), total })}
              {' · '}
              {skillName(item, locale)}
            </p>
            <fieldset style={{ border: 'none', margin: 0, padding: 0 }}>
              <legend style={{ fontSize: '1.1rem', fontWeight: 700, margin: '0.4rem 0 0.9rem', whiteSpace: 'pre-wrap' }}>{item.stem}</legend>
              {item.type === 'text' ? (
                <>
                  <label htmlFor="practice-answer" className="sr-only">{t('yourAnswer')}</label>
                  <input id="practice-answer" value={choice} onChange={(e) => setChoice(e.target.value)} disabled={!!feedback}
                    autoComplete="off" placeholder={t('yourAnswer')}
                    style={{ width: '100%', padding: '0.7rem', borderRadius: 10, border: '1px solid var(--card-border)', background: 'var(--bg-surface)', color: 'var(--text-primary)' }} />
                </>
              ) : (
                <div style={{ display: 'grid', gap: 8 }}>
                  {item.options.map((opt, i) => {
                    const multi = item.type === 'multiple_select';
                    const checked = multi ? picked.includes(i) : choice === String(i);
                    return (
                      <label key={i} style={{
                        display: 'flex', gap: 10, alignItems: 'center', padding: '0.7rem 0.8rem', borderRadius: 10,
                        border: `1px solid ${checked ? 'var(--accent)' : 'var(--card-border)'}`, cursor: feedback ? 'default' : 'pointer',
                      }}>
                        <input
                          type={multi ? 'checkbox' : 'radio'}
                          name="practice-option"
                          value={i}
                          checked={checked}
                          disabled={!!feedback}
                          onChange={() => {
                            if (multi) setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]));
                            else setChoice(String(i));
                          }}
                        />
                        <span>{opt}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </fieldset>

            <div aria-live="polite" style={{ minHeight: '1rem' }}>
              {feedback && (
                <div style={{ marginTop: '1rem', padding: '0.8rem 1rem', borderRadius: 10, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                  {feedback.is_correct === null ? (
                    <p style={{ margin: 0 }}>{t('savedNoFeedback')}</p>
                  ) : (
                    <p style={{ margin: 0, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8, color: feedback.is_correct ? 'var(--success)' : 'var(--error)' }}>
                      {feedback.is_correct ? <CheckCircle2 aria-hidden="true" size={18} /> : <XCircle aria-hidden="true" size={18} />}
                      {feedback.is_correct ? t('right') : t('wrong')}
                    </p>
                  )}
                  {feedback.is_correct === false && feedback.correct !== undefined && (
                    <p style={{ margin: '0.4rem 0 0' }}>{t('correctAnswer', { answer: correctText(item, feedback) })}</p>
                  )}
                  {feedback.explanation && <p style={{ margin: '0.4rem 0 0', color: 'var(--text-secondary)' }}>{feedback.explanation}</p>}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: 10, marginTop: '1rem', flexWrap: 'wrap' }}>
              {!feedback ? (
                <button type="submit" className="btn-primary" disabled={busy || !answerValue().trim()}>{t('check')}</button>
              ) : (
                <button type="button" className="btn-primary" onClick={goNext}>{t('next')}</button>
              )}
              {session.kind !== 'placement' && (
                <button type="button" className="btn-ghost" onClick={finish} disabled={busy}>{t('stop')}</button>
              )}
            </div>
          </form>
        )}

        {done && (
          <section style={card} aria-labelledby="summary-h">
            <h2 id="summary-h" style={{ fontSize: '1.2rem', fontWeight: 800, margin: '0 0 0.5rem' }}>{t('summaryTitle')}</h2>
            <p style={{ margin: '0 0 0.75rem' }}>{t('summaryScore', { correct: score.correct, answered: score.answered })}</p>
            {session.kind === 'placement' && placementDone && (
              <>
                <p style={{ margin: '0 0 0.5rem' }}>
                  {t('placementKnown', { count: placementDone.known_skill_ids?.length ?? 0 })}{' '}
                  {t('placementToLearn', { count: placementDone.to_learn_skill_ids?.length ?? 0 })}
                </p>
                {placementDone.skippable_lessons && placementDone.skippable_lessons.length > 0 && (
                  <>
                    <p style={{ margin: '0.5rem 0 0.25rem', fontWeight: 700 }}>{t('skippableTitle')}</p>
                    <ul style={{ margin: '0 0 0.5rem', paddingLeft: '1.2rem' }}>
                      {placementDone.skippable_lessons.map((l) => <li key={l.id}>{l.title}</li>)}
                    </ul>
                    <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('skippableHint')}</p>
                  </>
                )}
              </>
            )}
            {session.kind !== 'placement' && session.status !== 'finished' && (
              <button className="btn-primary" onClick={finish} disabled={busy} style={{ marginBottom: '0.75rem' }}>{t('saveResults')}</button>
            )}
            <p style={{ margin: '0.75rem 0 0', display: 'flex', gap: 14, flexWrap: 'wrap' }}>
              <Link href="/my-skills" style={{ color: 'var(--accent-text)', fontWeight: 700 }}>{t('seeSkills')}</Link>
              <Link href="/practice" style={{ color: 'var(--accent-text)', fontWeight: 700 }}>{t('morePractice')}</Link>
            </p>
          </section>
        )}
      </div>
    </PageTemplate>
  );
}
