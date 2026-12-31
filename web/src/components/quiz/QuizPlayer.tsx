'use client';

import React, { useEffect, useState, useRef } from 'react';
import { authFetch } from '@/lib/auth';
import { useTranslations } from 'next-intl';


// ─── Types ────────────────────────────────────────────────────────────────────

interface QuizQuestion {
  id: string;
  question: string;
  type: 'multiple_choice' | 'multiple_select' | 'true_false' | 'text';
  options: string[];
  points: number;
  position: number;
}

interface Quiz {
  id: string;
  title: string;
  description?: string;
  pass_score: number;
  time_limit?: number;   // minutes
  max_attempts: number;
  is_gating: boolean;
  questions: QuizQuestion[];
  // Phase 4: the server starts and times attempts
  requires_start?: boolean;
  question_count?: number;
  questions_per_attempt?: number | null;
  review_mode?: 'after_each_attempt' | 'after_passing' | 'after_last_attempt' | 'never';
}

interface StartedAttempt {
  attempt_id: string;
  attempt_number: number;
  deadline_at: string | null;
  server_time: string;
  questions: QuizQuestion[];
  /** Answers saved earlier on this attempt (part 19), restored when it resumes */
  saved_answers?: { question_id: string; answer: string }[];
}

interface GradedAnswer {
  question_id: string;
  answer: string;
  is_correct: boolean;
  explanation?: string | null;
  /** Option index as shown in this attempt, or the expected text. Only when review is allowed. */
  correct_answer?: string;
}

interface AttemptResult {
  attempt_id: string;
  score: number;
  passed: boolean;
  pass_score: number;
  earned: number;
  total: number;
  time_taken?: number;
  status?: 'submitted' | 'expired';
  expired?: boolean;
  attempts_left?: number | null;
  review_available?: boolean;
  message?: string;
  /** Time ran out first, so the answers saved before then were graded */
  graded_saved_answers?: boolean;
  answers: GradedAnswer[];
}

interface PastAttempt {
  id: string;
  attempt_number?: number;
  status?: 'in_progress' | 'submitted' | 'expired';
  score: number | null;
  passed: boolean | null;
  completed_at: string | null;
}

// ─── Sub-component: Score Ring ────────────────────────────────────────────────

function ScoreRing({ score, passed }: { score: number; passed: boolean }) {
  const t = useTranslations('ui.quizQuizPlayer');
  const r = 54;
  const circ = 2 * Math.PI * r;
  const dash = (score / 100) * circ;
  const color = passed ? '#22c55e' : '#ef4444';

  return (
    <div style={{ position: 'relative', width: 140, height: 140 }}>
      <svg width={140} height={140} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={70} cy={70} r={r} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth={10} />
        <circle
          cx={70} cy={70} r={r} fill="none" stroke={color} strokeWidth={10}
          strokeDasharray={`${dash} ${circ}`}
          strokeLinecap="round"
          style={{ transition: 'stroke-dasharray 1s ease' }}
        />
      </svg>
      <div style={{
        position: 'absolute', inset: 0,
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      }}>
        <span style={{ fontSize: '2rem', fontWeight: 800, color, lineHeight: 1 }}>{score}%</span>
        <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: 2 }}>
          {passed ? t('passed') : t('failed')}
        </span>
      </div>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

interface QuizPlayerProps {
  lessonId: string;
  /** Called after an attempt is graded, e.g. so the course page can re-read its lesson locks. */
  onSubmitted?: (result: { passed: boolean; score: number }) => void;
}

export default function QuizPlayer({ lessonId, onSubmitted }: QuizPlayerProps) {
  const t = useTranslations('ui.quizQuizPlayer');
  const [quiz, setQuiz]               = useState<Quiz | null>(null);
  const [loading, setLoading]         = useState(true);
  const [error, setError]             = useState('');

  // Quiz-taking state
  const [started, setStarted]         = useState(false);
  const [answers, setAnswers]         = useState<Record<string, string>>({});  // questionId → answer
  const [submitting, setSubmitting]   = useState(false);
  const [result, setResult]           = useState<AttemptResult | null>(null);
  const [attempt, setAttempt]         = useState<StartedAttempt | null>(null);
  const [starting, setStarting]       = useState(false);

  // Past attempts
  const [pastAttempts, setPastAttempts] = useState<PastAttempt[]>([]);
  const [loadingAttempts, setLoadingAttempts] = useState(false);

  // Timer
  const [timeLeft, setTimeLeft]       = useState<number | null>(null);  // seconds
  const [saveState, setSaveState]     = useState<'idle' | 'pending' | 'saving' | 'saved' | 'failed'>('idle');
  const timerRef                      = useRef<NodeJS.Timeout | null>(null);
  // Server clock minus this device's clock, so a wrong device clock cannot change the deadline
  const clockSkewRef                  = useRef<number>(0);

  // ── Fetch quiz ────────────────────────────────────────────────────────────
  useEffect(() => {
    setLoading(true);
    authFetch(`/api/quizzes/lesson/${lessonId}`)
      .then((r) => {
        if (r.status === 404) return null;
        if (!r.ok) throw new Error(t('failedToLoadQuiz'));
        return r.json();
      })
      .then((data) => setQuiz(data))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [lessonId]);

  // ── Fetch past attempts whenever quiz is loaded ───────────────────────────
  useEffect(() => {
    if (!quiz) return;
    setLoadingAttempts(true);
    authFetch(`/api/quizzes/${quiz.id}/attempts/mine`)
      .then((r) => r.ok ? r.json() : [])
      .then(setPastAttempts)
      .finally(() => setLoadingAttempts(false));
  }, [quiz]);

  // ── Timer countdown ───────────────────────────────────────────────────────
  // The deadline comes from the server; this only shows it and submits when it passes.
  useEffect(() => {
    if (!started || !attempt?.deadline_at) return;
    const deadline = new Date(attempt.deadline_at).getTime();
    const tick = () => {
      const left = Math.max(0, Math.round((deadline - (Date.now() + clockSkewRef.current)) / 1000));
      setTimeLeft(left);
      if (left <= 0) { handleSubmit(true); return; }
      timerRef.current = setTimeout(tick, 1000);
    };
    tick();
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started, attempt?.attempt_id]);

  function refreshAttempts(quizId: string) {
    authFetch(`/api/quizzes/${quizId}/attempts/mine`)
      .then((r) => r.ok ? r.json() : [])
      .then(setPastAttempts);
  }

  // ─── Handlers ──────────────────────────────────────────────────────────────

  // Starts an attempt on the server, or resumes the one already open
  async function handleStart() {
    if (!quiz || starting) return;
    setStarting(true);
    setError('');
    try {
      const res = await authFetch(`/api/quizzes/${quiz.id}/attempts`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || t('couldNotStartThe'));
      clockSkewRef.current = new Date(data.server_time).getTime() - Date.now();
      setAttempt(data);
      // Resuming: put back the answers saved on this attempt
      setAnswers(Object.fromEntries(
        ((data as StartedAttempt).saved_answers ?? []).map((a) => [a.question_id, a.answer]),
      ));
      setSaveState('idle');
      setResult(null);
      setTimeLeft(null);
      setStarted(true);
      refreshAttempts(quiz.id);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setStarting(false);
    }
  }

  function handleAnswer(questionId: string, value: string) {
    setAnswers((prev) => ({ ...prev, [questionId]: value }));
    setSaveState('pending');
  }

  /** Ticks an option on or off in a "choose all that apply" answer ("0,2"). */
  function toggleOption(questionId: string, index: number) {
    const current = (answers[questionId] ?? '').split(',').filter(Boolean).map(Number);
    const next = current.includes(index) ? current.filter((i) => i !== index) : [...current, index];
    handleAnswer(questionId, next.sort((a, b) => a - b).join(','));
  }

  // Saves answers a moment after each change, so a reload or a lost connection keeps them,
  // and so they count if time runs out before the attempt is submitted
  useEffect(() => {
    if (!started || !attempt || !quiz || saveState !== 'pending') return;
    const timer = setTimeout(async () => {
      setSaveState('saving');
      try {
        const res = await authFetch(`/api/quizzes/${quiz.id}/attempts/${attempt.attempt_id}/answers`, {
          method: 'PUT',
          body: JSON.stringify({
            answers: Object.entries(answers).map(([question_id, answer]) => ({ question_id, answer })),
          }),
        });
        setSaveState(res.ok ? 'saved' : 'failed');
      } catch {
        setSaveState('failed');
      }
    }, 1200);
    return () => clearTimeout(timer);
  }, [answers, saveState, started, attempt, quiz]);

  async function handleSubmit(_timedOut = false) {
    if (!quiz || !attempt || submitting) return;
    if (timerRef.current) clearTimeout(timerRef.current);

    const payload = {
      attempt_id: attempt.attempt_id,
      answers: attempt.questions.map((q) => ({
        question_id: q.id,
        answer: answers[q.id] ?? '',
      })),
    };

    setSubmitting(true);
    try {
      const res = await authFetch(`/api/quizzes/${quiz.id}/attempt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || t('submissionFailed'));
      setResult(data);
      setStarted(false);
      setTimeLeft(null);
      // XP for a passed quiz is awarded by the server when it grades the attempt.
      onSubmitted?.({ passed: Boolean(data.passed), score: data.score ?? 0 });
      refreshAttempts(quiz.id);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSubmitting(false);
    }
  }

  // ─── Render helpers ────────────────────────────────────────────────────────

  function fmtTime(s: number) {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${m}:${sec.toString().padStart(2, '0')}`;
  }

  // ─── States ────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-muted)' }}>
        {t('loadingQuiz')}
      </div>
    );
  }

  if (!quiz) {
    return (
      <div style={{
        padding: '2.5rem', textAlign: 'center', color: 'var(--text-muted)',
        background: 'var(--overlay-1)', borderRadius: 16, border: '1px dashed var(--card-border)',
      }}>
        <div style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>📝</div>
        <p style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>{t('noQuizForThis')}</p>
        <p style={{ fontSize: '0.85rem', marginTop: '0.4rem' }}>{t('theInstructorHasnT')}</p>
      </div>
    );
  }

  const attemptQuestions = attempt?.questions ?? [];
  const answeredCount = Object.values(answers).filter((a) => a !== '').length;
  const totalQuestions = attemptQuestions.length;
  const questionCount =
    quiz.question_count ?? quiz.questions.length;
  const openAttempt = pastAttempts.find((a) => a.status === 'in_progress');
  const closedAttempts = pastAttempts.filter((a) => a.status !== 'in_progress');
  const attemptsUsed = pastAttempts.length;
  const attemptsLeft = quiz.max_attempts > 0 ? Math.max(0, quiz.max_attempts - attemptsUsed) : null;
  const canAttempt = !!openAttempt || attemptsLeft === null || attemptsLeft > 0;

  // ── Result screen ─────────────────────────────────────────────────────────
  if (result) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>

        {/* Result header */}
        <div style={{
          background: result.passed
            ? 'linear-gradient(135deg, rgba(34,197,94,0.15), rgba(16,185,129,0.08))'
            : 'linear-gradient(135deg, rgba(239,68,68,0.15), rgba(220,38,38,0.08))',
          border: `1px solid ${result.passed ? 'rgba(34,197,94,0.3)' : 'rgba(239,68,68,0.3)'}`,
          borderRadius: 20, padding: '2rem',
          display: 'flex', alignItems: 'center', gap: '2rem', flexWrap: 'wrap',
        }}>
          <ScoreRing score={result.score} passed={result.passed} />
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ fontSize: '1.5rem', fontWeight: 800, fontFamily: 'Outfit, sans-serif', color: 'var(--text-primary)' }}>
              {result.passed ? t('youPassed') : t('keepStudying')}
            </div>
            {result.expired && (
              <div style={{ color: 'var(--error)', marginTop: '0.4rem', fontSize: '0.9rem' }}>
                {result.message || t('timeRanOutBefore')}
              </div>
            )}
            {result.graded_saved_answers && (
              <div style={{ color: 'var(--warning)', marginTop: '0.4rem', fontSize: '0.9rem' }}>
                {t('gradedSavedAnswers')}
              </div>
            )}
            <div style={{ color: 'var(--text-secondary)', marginTop: '0.4rem', fontSize: '0.9rem' }}>
              {t('youScored')}{' '}<strong style={{ color: 'var(--text-primary)' }}>{result.score}%</strong>{' '}{t('passingScoreIs', { passScore: result.pass_score ?? '' })}
            </div>
            <div style={{ display: 'flex', gap: '1rem', marginTop: '1rem', flexWrap: 'wrap' }}>
              <span style={{ background: 'var(--overlay-2)', borderRadius: 8, padding: '0.3rem 0.75rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                {result.expired ? t('notGraded') : t('ofPoints', { resultEarned: result.earned ?? '', resultTotal: result.total ?? '' })}
              </span>
              {result.time_taken && (
                <span style={{ background: 'var(--overlay-2)', borderRadius: 8, padding: '0.3rem 0.75rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  ⏱ {fmtTime(result.time_taken)}
                </span>
              )}
            </div>
            <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.25rem' }}>
              {canAttempt && (
                <button
                  onClick={handleStart}
                  style={{
                    padding: '0.55rem 1.25rem', borderRadius: 10,
                    background: '#0c3b2e', color: '#fde047', fontWeight: 700, fontSize: '0.88rem',
                    border: '1px solid rgba(253,224,71,0.3)', cursor: 'pointer',
                  }}
                >
                  {t('tryAgain')}{' '}{attemptsLeft !== null ? t('left', { attemptsLeft: attemptsLeft ?? '' }) : ''}
                </button>
              )}
            </div>
          </div>
        </div>

        {!result.expired && !result.review_available && (
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
            {quiz.review_mode === 'never'
              ? t('theInstructorDoesNot')
              : quiz.review_mode === 'after_passing'
                ? t('theAnswersAreShown')
                : t('theAnswersAreShown2')}
          </p>
        )}

        {/* Per-question breakdown, when the quiz settings allow it */}
        {result.review_available && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            {t('questionReview')}
          </h3>
          {attemptQuestions.map((q, i) => {
            const gradedAnswer = result.answers.find((a) => a.question_id === q.id);
            const correct = gradedAnswer?.is_correct ?? false;
            return (
              <div key={q.id} style={{
                background: correct ? 'rgba(34,197,94,0.06)' : 'rgba(239,68,68,0.06)',
                border: `1px solid ${correct ? 'rgba(34,197,94,0.2)' : 'rgba(239,68,68,0.2)'}`,
                borderRadius: 14, padding: '1.25rem',
              }}>
                <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
                  <span style={{
                    width: 28, height: 28, borderRadius: '50%', flexShrink: 0,
                    background: correct ? 'rgba(34,197,94,0.2)' : 'rgba(239,68,68,0.2)',
                    color: correct ? 'var(--success)' : 'var(--error)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: '0.85rem', fontWeight: 700,
                  }}>
                    {correct ? '✓' : '✗'}
                  </span>
                  <div style={{ flex: 1 }}>
                    <p style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.4rem' }}>
                      Q{i + 1}. {q.question}
                    </p>
                    {q.type !== 'text' && q.options.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', marginBottom: '0.5rem' }}>
                        {q.options.map((opt, oi) => {
                          // A "choose all that apply" answer lists several indexes ("0,2")
                          const inList = (v?: string) => (v ?? '').split(',').map((x) => x.trim()).includes(String(oi));
                          const isStudentPick = inList(gradedAnswer?.answer);
                          const isCorrectOption = inList(gradedAnswer?.correct_answer);
                          return (
                            <div key={oi} style={{
                              padding: '0.35rem 0.75rem', borderRadius: 8, fontSize: '0.85rem',
                              background: isStudentPick
                                ? (correct ? 'rgba(34,197,94,0.2)' : 'rgba(239,68,68,0.2)')
                                : isCorrectOption ? 'rgba(34,197,94,0.1)' : 'rgba(255,255,255,0.04)',
                              color: isStudentPick || isCorrectOption ? 'var(--text-primary)' : 'var(--text-muted)',
                              border: isStudentPick
                                ? `1px solid ${correct ? 'rgba(34,197,94,0.4)' : 'rgba(239,68,68,0.4)'}`
                                : isCorrectOption ? '1px dashed rgba(34,197,94,0.4)' : '1px solid transparent',
                            }}>
                              {isStudentPick ? (correct ? '✓ ' : '✗ ') : isCorrectOption ? '✓ ' : ''}{opt}
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {q.type === 'text' && (
                      <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '0.4rem' }}>
                        {t('yourAnswer')}{' '}<strong style={{ color: 'var(--text-primary)' }}>{gradedAnswer?.answer || t('empty')}</strong>
                        {!correct && gradedAnswer?.correct_answer && (
                          <>{' '}{t('expected')}{' '}<strong style={{ color: 'var(--success)' }}>{gradedAnswer.correct_answer}</strong></>
                        )}
                      </div>
                    )}
                    {gradedAnswer?.explanation && (
                      <div style={{
                        fontSize: '0.82rem', color: 'var(--text-secondary)',
                        background: 'var(--overlay-1)', borderRadius: 8,
                        padding: '0.5rem 0.75rem', marginTop: '0.3rem',
                        borderInlineStart: '3px solid rgba(99,102,241,0.5)',
                      }}>
                        💡 {gradedAnswer.explanation}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        )}
      </div>
    );
  }

  // ── Quiz-taking screen ────────────────────────────────────────────────────
  if (started) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>

        {/* Header bar */}
        <div style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          background: 'rgba(12,59,46,0.25)', borderRadius: 12, padding: '0.75rem 1.25rem',
          border: '1px solid rgba(12,59,46,0.5)',
        }}>
          <span style={{ fontWeight: 700, color: 'var(--highlight-text)', fontSize: '0.9rem' }}>
            {quiz.title}
          </span>
          <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
            <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              {t('answered', { answeredCount: answeredCount ?? '', totalQuestions: totalQuestions ?? '' })}
            </span>
            {timeLeft !== null && (
              <span style={{
                fontSize: '0.88rem', fontWeight: 700, fontFamily: 'monospace',
                color: timeLeft < 60 ? '#ef4444' : '#10b981',
                background: 'var(--overlay-2)', borderRadius: 8,
                padding: '0.25rem 0.65rem',
              }}>
                ⏱ {fmtTime(timeLeft)}
              </span>
            )}
          </div>
        </div>

        {/* Questions */}
        {attemptQuestions.map((q, i) => (
          <div key={q.id} style={{
            background: 'var(--overlay-1)',
            border: `1px solid ${answers[q.id] !== undefined ? 'rgba(253,224,71,0.25)' : 'rgba(255,255,255,0.08)'}`,
            borderRadius: 16, padding: '1.5rem',
            transition: 'border-color 0.2s',
          }}>
            <div style={{ display: 'flex', gap: '0.75rem', marginBottom: '1rem' }}>
              <span style={{
                width: 28, height: 28, borderRadius: '50%', flexShrink: 0,
                background: answers[q.id] !== undefined ? '#0c3b2e' : 'rgba(255,255,255,0.08)',
                color: answers[q.id] !== undefined ? 'var(--highlight-text)' : 'var(--text-muted)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: '0.8rem', fontWeight: 700, border: '1px solid var(--card-border)',
              }}>
                {i + 1}
              </span>
              <p style={{ fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.5, flex: 1 }}>{q.question}</p>
            </div>

            {/* Multiple choice / True-false options */}
            {q.type === 'multiple_select' && (
              <p id={`q-${q.id}-hint`} style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '0 0 0.5rem' }}>{t('chooseAllThatApply')}</p>
            )}
            {(q.type === 'multiple_choice' || q.type === 'true_false' || q.type === 'multiple_select') && (
              <div
                role={q.type === 'multiple_select' ? 'group' : 'radiogroup'}
                aria-label={q.question}
                aria-describedby={q.type === 'multiple_select' ? `q-${q.id}-hint` : undefined}
                style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}
              >
                {q.options.map((opt, oi) => {
                  const many = q.type === 'multiple_select';
                  const selected = many
                    ? (answers[q.id] ?? '').split(',').includes(String(oi))
                    : answers[q.id] === String(oi);
                  return (
                    <button
                      key={oi}
                      type="button"
                      role={many ? 'checkbox' : 'radio'}
                      aria-checked={selected}
                      onClick={() => (many ? toggleOption(q.id, oi) : handleAnswer(q.id, String(oi)))}
                      style={{
                        textAlign: 'start', padding: '0.7rem 1rem', borderRadius: 10,
                        cursor: 'pointer', fontWeight: selected ? 700 : 400,
                        fontSize: '0.9rem', transition: 'all 0.15s',
                        background: selected ? 'rgba(12,59,46,0.5)' : 'rgba(255,255,255,0.04)',
                        color: selected ? 'var(--highlight-text)' : 'var(--text-secondary)',
                        border: selected ? '1px solid rgba(253,224,71,0.4)' : '1px solid rgba(255,255,255,0.08)',
                      }}
                    >
                      <span style={{
                        display: 'inline-flex', width: 22, height: 22, borderRadius: many ? 5 : '50%',
                        background: selected ? '#fde047' : 'rgba(255,255,255,0.1)',
                        color: selected ? '#0c3b2e' : 'var(--text-muted)',
                        alignItems: 'center', justifyContent: 'center',
                        fontSize: '0.72rem', fontWeight: 700, marginInlineEnd: '0.75rem',
                      }}>
                        {String.fromCharCode(65 + oi)}
                      </span>
                      {opt}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Text input */}
            {q.type === 'text' && (
              <input aria-label={t('typeYourAnswer')}
                type="text"
                placeholder={t('typeYourAnswer')}
                value={answers[q.id] ?? ''}
                onChange={(e) => handleAnswer(q.id, e.target.value)}
                style={{
                  width: '100%', padding: '0.75rem 1rem', borderRadius: 10,
                  background: 'var(--overlay-1)', border: '1px solid var(--card-border)',
                  color: 'var(--text-primary)', fontSize: '0.9rem', outline: 'none',
                  boxSizing: 'border-box',
                }}
              />
            )}
          </div>
        ))}

        {/* Saving status: answers are kept on the server as the learner goes */}
        <p role="status" aria-live="polite" style={{ fontSize: '0.78rem', margin: 0, color: saveState === 'failed' ? 'var(--error)' : 'var(--text-muted)' }}>
          {saveState === 'saving' && t('savingAnswers')}
          {saveState === 'saved' && t('answersSaved')}
          {saveState === 'failed' && t('answersNotSaved')}
        </p>

        {/* Submit button */}
        <button
          onClick={() => handleSubmit(false)}
          disabled={submitting}
          style={{
            padding: '0.9rem 2rem', borderRadius: 12, fontWeight: 700,
            fontSize: '1rem', cursor: submitting ? 'not-allowed' : 'pointer',
            background: 'linear-gradient(135deg, #0c3b2e, #15805a)',
            color: '#fde047', border: '1px solid rgba(253,224,71,0.3)',
            opacity: submitting ? 0.7 : 1, transition: 'opacity 0.2s',
          }}
        >
          {submitting ? t('grading') : t('submitQuizAnswered', { answeredCount: answeredCount ?? '', totalQuestions: totalQuestions ?? '' })}
        </button>
      </div>
    );
  }

  // ── Landing screen (pre-start) ────────────────────────────────────────────
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>

      {/* Quiz info card */}
      <div style={{
        background: 'linear-gradient(135deg, rgba(12,59,46,0.3), rgba(21,128,90,0.15))',
        border: '1px solid rgba(12,59,46,0.5)', borderRadius: 20, padding: '2rem',
      }}>
        <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--highlight-text)', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: '0.5rem' }}>
          {t('lessonQuiz')}
        </div>
        <h2 style={{ fontSize: '1.4rem', fontWeight: 800, fontFamily: 'Outfit, sans-serif', color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
          {quiz.title}
        </h2>
        {quiz.description && (
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', lineHeight: 1.6, marginBottom: '1rem' }}>
            {quiz.description}
          </p>
        )}
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <span style={{ background: 'var(--overlay-2)', borderRadius: 8, padding: '0.35rem 0.85rem', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
            📋 {questionCount}{' '}{t('question')}{questionCount !== 1 ? 's' : ''}
          </span>
          <span style={{ background: 'var(--overlay-2)', borderRadius: 8, padding: '0.35rem 0.85rem', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
            {t('pass', { passScore: quiz.pass_score ?? '' })}
          </span>
          {quiz.time_limit && (
            <span style={{ background: 'var(--overlay-2)', borderRadius: 8, padding: '0.35rem 0.85rem', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              {t('minLimit', { timeLimit: quiz.time_limit ?? '' })}
            </span>
          )}
          <span style={{ background: 'var(--overlay-2)', borderRadius: 8, padding: '0.35rem 0.85rem', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
            🔄 {quiz.max_attempts === 0 ? t('unlimited') : quiz.max_attempts}{' '}{t('attempt')}{quiz.max_attempts !== 1 ? 's' : ''}
          </span>
          {quiz.is_gating && (
            <span style={{ background: 'rgba(253,224,71,0.1)', borderRadius: 8, padding: '0.35rem 0.85rem', fontSize: '0.82rem', color: 'var(--highlight-text)', border: '1px solid rgba(253,224,71,0.2)' }}>
              {t('requiredToContinue')}
            </span>
          )}
        </div>
      </div>

      {/* Past attempts summary */}
      {closedAttempts.length > 0 && (
        <div style={{ background: 'var(--overlay-1)', borderRadius: 14, padding: '1.25rem', border: '1px solid var(--card-border)' }}>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '0.75rem' }}>
            {t('yourAttempts')}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {closedAttempts.map((a, i) => (
              <div key={a.id} style={{
                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                padding: '0.5rem 0.75rem', borderRadius: 8,
                background: a.passed ? 'rgba(34,197,94,0.08)' : 'rgba(239,68,68,0.06)',
                border: `1px solid ${a.passed ? 'rgba(34,197,94,0.2)' : 'rgba(239,68,68,0.15)'}`,
              }}>
                <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{t('attempt2', { closedAttemptsICount: a.attempt_number ?? closedAttempts.length - i })}</span>
                <span style={{ fontSize: '0.85rem', fontWeight: 700, color: a.passed ? 'var(--success)' : 'var(--error)' }}>
                  {a.status === 'expired' ? t('timeRanOut') : `${a.score ?? 0}% — ${a.passed ? 'Passed' : 'Failed'}`}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Start button */}
      {error && <p style={{ color: 'var(--error)', fontSize: '0.9rem' }}>{error}</p>}
      {canAttempt ? (
        <button
          onClick={handleStart}
          disabled={starting}
          style={{
            padding: '1rem 2rem', borderRadius: 14, fontWeight: 700, fontSize: '1rem',
            cursor: 'pointer', background: 'linear-gradient(135deg, #0c3b2e, #15805a)',
            color: '#fde047', border: '1px solid rgba(253,224,71,0.3)',
            transition: 'transform 0.15s, box-shadow 0.15s',
          }}
          onMouseEnter={(e) => {
            (e.currentTarget as HTMLElement).style.transform = 'translateY(-2px)';
            (e.currentTarget as HTMLElement).style.boxShadow = '0 8px 24px rgba(12,59,46,0.4)';
          }}
          onMouseLeave={(e) => {
            (e.currentTarget as HTMLElement).style.transform = 'translateY(0)';
            (e.currentTarget as HTMLElement).style.boxShadow = 'none';
          }}
        >
          {starting ? t('starting') : openAttempt ? t('resumeQuiz') : closedAttempts.length > 0 ? `Retry Quiz ${attemptsLeft !== null ? `(${attemptsLeft} attempt${attemptsLeft !== 1 ? 's' : ''} left)` : ''}` : t('startQuiz')}
        </button>
      ) : (
        <div style={{
          padding: '1rem', borderRadius: 12, textAlign: 'center',
          background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)',
          color: 'var(--error)', fontWeight: 600, fontSize: '0.9rem',
        }}>
          {t('youVeUsedAll', { maxAttempts: quiz.max_attempts ?? '' })}
        </div>
      )}
    </div>
  );
}
