'use client';

import React, { useEffect, useRef, useState } from 'react';
import { authFetch } from '@/lib/auth';
import { useTranslations } from 'next-intl';
import QuizResults from './QuizResults';

// ─── Types ────────────────────────────────────────────────────────────────────

interface QuizQuestion {
  id: string;
  question: string;
  type: 'multiple_choice' | 'multiple_select' | 'true_false' | 'text';
  options: string[];
  correct: string;
  accepted_answers?: string[];
  explanation?: string;
  points: number;
  position: number;
}

type ReviewMode = 'after_each_attempt' | 'after_passing' | 'after_last_attempt' | 'never';

interface Quiz {
  id: string;
  title: string;
  description?: string;
  pass_score: number;
  time_limit?: number | null;
  max_attempts: number;
  is_gating: boolean;
  questions_per_attempt?: number | null;
  shuffle_questions?: boolean;
  shuffle_options?: boolean;
  review_mode?: ReviewMode;
  questions: QuizQuestion[];
}

interface QuizBuilderProps {
  lessonId: string;
  lessonTitle: string;
}

/** "0,2" → [0, 2] */
const picked = (correct: string) =>
  correct.split(',').map((x) => x.trim()).filter((x) => /^\d+$/.test(x)).map(Number);

// ─── Empty question form state ────────────────────────────────────────────────

type QuestionFormState = {
  question: string;
  type: 'multiple_choice' | 'multiple_select' | 'true_false' | 'text';
  options: string[];
  correct: string;
  /** Other accepted answers for text questions, one per line */
  accepted: string;
  explanation: string;
  points: number;
};

const emptyQuestion = (): QuestionFormState => ({
  question: '',
  type: 'multiple_choice',
  options: ['', '', '', ''],
  correct: '0',
  accepted: '',
  explanation: '',
  points: 1,
});


// ─── Sub-component: Question Form ─────────────────────────────────────────────

function QuestionForm({
  initial,
  onSave,
  onCancel,
  saving,
}: {
  initial: QuestionFormState;
  onSave: (data: QuestionFormState) => void;
  onCancel: () => void;
  saving: boolean;
}) {
  const tr = useTranslations('ui.quizQuizBuilder');
  const [form, setForm] = useState<QuestionFormState>(initial);

  function setField<K extends keyof QuestionFormState>(key: K, value: QuestionFormState[K]) {

    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function setOption(index: number, value: string) {
    const next = [...form.options];
    next[index] = value;
    setField('options', next);
  }

  function addOption() {
    if (form.options.length >= 6) return;
    setField('options', [...form.options, '']);
  }

  function removeOption(index: number) {
    if (form.options.length <= 2) return;
    const next = form.options.filter((_, i) => i !== index);
    let newCorrect: string;
    if (form.type === 'multiple_select') {
      // Drop the removed option from the right answers and shift the ones after it
      newCorrect = picked(form.correct)
        .filter((i) => i !== index)
        .map((i) => (i > index ? i - 1 : i))
        .join(',');
    } else {
      // If correct index pointed beyond new length, reset it
      newCorrect = parseInt(form.correct) >= next.length ? '0' : form.correct;
    }
    setForm((prev) => ({ ...prev, options: next, correct: newCorrect }));
  }

  /** "Choose all that apply": ticks an option on or off as a right answer. */
  function toggleCorrect(index: number) {
    const cur = picked(form.correct);
    const next = cur.includes(index) ? cur.filter((i) => i !== index) : [...cur, index];
    setField('correct', next.sort((a, b) => a - b).join(','));
  }

  const isRight = (i: number) =>
    form.type === 'multiple_select' ? picked(form.correct).includes(i) : form.correct === String(i);

  const inputStyle: React.CSSProperties = {
    width: '100%', padding: '0.65rem 0.9rem', borderRadius: 10,
    background: 'var(--overlay-1)', border: '1px solid var(--card-border)',
    color: 'var(--text-primary)', fontSize: '0.9rem', outline: 'none', boxSizing: 'border-box',
  };

  const labelStyle: React.CSSProperties = {
    display: 'block', fontSize: '0.78rem', fontWeight: 700,
    color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '0.4rem',
  };

  return (
    <div style={{
      background: 'rgba(12,59,46,0.15)', border: '1px solid rgba(12,59,46,0.4)',
      borderRadius: 16, padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem',
    }}>

      {/* Question type selector */}
      <div>
        <label style={labelStyle}>{tr('questionType')}</label>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          {(['multiple_choice', 'multiple_select', 'true_false', 'text'] as const).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={form.type === t}
              onClick={() => {
                const next = { ...form, type: t };
                if (t === 'true_false') next.options = ['True', 'False'];
                if (t === 'text') next.options = [];
                // Coming from true/false or text, start with four empty options
                if ((t === 'multiple_choice' || t === 'multiple_select') && (form.type === 'true_false' || form.type === 'text')) {
                  next.options = ['', '', '', ''];
                }
                if (t === 'multiple_choice' && form.type === 'multiple_select') next.correct = String(picked(form.correct)[0] ?? 0);
                if (t === 'multiple_select' && form.type !== 'multiple_select') next.correct = /^\d+$/.test(form.correct) ? form.correct : '';
                setForm(next);
              }}
              style={{
                padding: '0.45rem 0.9rem', borderRadius: 8, cursor: 'pointer',
                fontSize: '0.82rem', fontWeight: 600,
                background: form.type === t ? '#0c3b2e' : 'rgba(255,255,255,0.06)',
                color: form.type === t ? 'var(--highlight-text)' : 'var(--text-secondary)',
                border: form.type === t ? '1px solid rgba(253,224,71,0.35)' : '1px solid rgba(255,255,255,0.1)',
              }}
            >
              {t === 'multiple_choice' ? tr('multipleChoice') : t === 'multiple_select' ? tr('multipleSelect') : t === 'true_false' ? tr('trueFalse') : tr('textAnswer')}
            </button>
          ))}
        </div>
      </div>

      {/* Question text */}
      <div>
        <label htmlFor="quiz-quizbuilder-question" style={labelStyle}>{tr('question')}</label>
        <textarea id="quiz-quizbuilder-question"
          rows={2}
          placeholder={tr('enterYourQuestion')}
          value={form.question}
          onChange={(e) => setField('question', e.target.value)}
          style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit' }}
        />
      </div>

      {/* Options for MC */}
      {(form.type === 'multiple_choice' || form.type === 'multiple_select') && (
        <div>
          <label style={labelStyle}>{form.type === 'multiple_select' ? tr('answerOptionsSelectAll') : tr('answerOptionsSelectThe')}</label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {form.options.map((opt, i) => (
              <div key={i} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                <button
                  type="button"
                  onClick={() => (form.type === 'multiple_select' ? toggleCorrect(i) : setField('correct', String(i)))}
                  title={tr('markAsCorrect')}
                  aria-label={tr('markAsCorrectOption', { option: String.fromCharCode(65 + i) })}
                  aria-pressed={isRight(i)}
                  style={{
                    width: 28, height: 28, borderRadius: form.type === 'multiple_select' ? 6 : '50%', flexShrink: 0, cursor: 'pointer',
                    background: isRight(i) ? '#22c55e' : 'rgba(255,255,255,0.08)',
                    border: isRight(i) ? '2px solid #22c55e' : '2px solid rgba(255,255,255,0.15)',
                    color: isRight(i) ? '#fff' : 'var(--text-muted)',
                    fontSize: '0.75rem', fontWeight: 700,
                  }}
                >
                  {isRight(i) ? '✓' : String.fromCharCode(65 + i)}
                </button>
                <input aria-label={tr('option', { fromCharCodeI: String.fromCharCode(65 + i) })}
                  type="text"
                  placeholder={tr('option', { fromCharCodeI: String.fromCharCode(65 + i) })}
                  value={opt}
                  onChange={(e) => setOption(i, e.target.value)}
                  style={{ ...inputStyle, flex: 1 }}
                />
                {form.options.length > 2 && (
                  <button aria-label={tr('removeOption')}
                    onClick={() => removeOption(i)}
                    style={{
                      width: 28, height: 28, borderRadius: 8, cursor: 'pointer',
                      background: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.25)',
                      color: 'var(--error)', fontSize: '1rem', flexShrink: 0,
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
            {form.options.length < 6 && (
              <button
                onClick={addOption}
                style={{
                  padding: '0.45rem', borderRadius: 8, cursor: 'pointer',
                  background: 'var(--overlay-1)', border: '1px dashed var(--card-border)',
                  color: 'var(--text-muted)', fontSize: '0.85rem',
                }}
              >
                {tr('addOption')}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Options for True/False */}
      {form.type === 'true_false' && (
        <div>
          <label style={labelStyle}>{tr('correctAnswer')}</label>
          <div style={{ display: 'flex', gap: '0.75rem' }}>
            {['True', 'False'].map((label, i) => (
              <button
                key={label}
                onClick={() => setField('correct', String(i))}
                style={{
                  flex: 1, padding: '0.7rem', borderRadius: 10, cursor: 'pointer',
                  fontWeight: 700, fontSize: '0.9rem',
                  background: form.correct === String(i) ? (i === 0 ? 'rgba(34,197,94,0.2)' : 'rgba(239,68,68,0.2)') : 'rgba(255,255,255,0.05)',
                  color: form.correct === String(i) ? (i === 0 ? 'var(--success)' : 'var(--error)') : 'var(--text-muted)',
                  border: form.correct === String(i)
                    ? `1px solid ${i === 0 ? 'rgba(34,197,94,0.4)' : 'rgba(239,68,68,0.4)'}`
                    : '1px solid rgba(255,255,255,0.1)',
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Correct answer keyword for text type */}
      {form.type === 'text' && (
        <div>
          <label htmlFor="quiz-quizbuilder-correctanswer2" style={labelStyle}>{tr('correctAnswer2')}</label>
          <input id="quiz-quizbuilder-correctanswer2"
            type="text"
            placeholder={tr('eGPhotosynthesis')}
            value={form.correct}
            onChange={(e) => setField('correct', e.target.value)}
            style={inputStyle}
          />
          <label htmlFor="quiz-quizbuilder-otheracceptedanswersone" style={{ ...labelStyle, marginTop: '0.75rem' }}>{tr('otherAcceptedAnswersOne')}</label>
          <textarea id="quiz-quizbuilder-otheracceptedanswersone"
            rows={3}
            placeholder={tr('eGPhotoSynthesis')}
            value={form.accepted}
            onChange={(e) => setField('accepted', e.target.value)}
            style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit' }}
          />
          <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.35rem' }}>
            {tr('anAnswerIsCorrect')}
          </p>
        </div>
      )}

      {/* Explanation */}
      <div>
        <label htmlFor="quiz-quizbuilder-explanationshownafteranswering" style={labelStyle}>{tr('explanationShownAfterAnswering')}</label>
        <input id="quiz-quizbuilder-explanationshownafteranswering"
          type="text"
          placeholder={tr('whyIsThisThe')}
          value={form.explanation}
          onChange={(e) => setField('explanation', e.target.value)}
          style={inputStyle}
        />
      </div>

      {/* Points */}
      <div>
        <label htmlFor="quiz-quizbuilder-points" style={labelStyle}>{tr('points')}</label>
        <input id="quiz-quizbuilder-points"
          type="number"
          min={1}
          value={form.points}
          onChange={(e) => setField('points', parseInt(e.target.value) || 1)}
          style={{ ...inputStyle, width: 80 }}
        />
      </div>

      {/* Actions */}
      <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.5rem' }}>
        <button
          onClick={() => onSave(form)}
          disabled={saving || !form.question.trim()}
          style={{
            padding: '0.6rem 1.4rem', borderRadius: 10, fontWeight: 700, cursor: saving ? 'not-allowed' : 'pointer',
            background: 'linear-gradient(135deg, #0c3b2e, #15805a)',
            color: '#fde047', border: '1px solid rgba(253,224,71,0.3)',
            opacity: saving || !form.question.trim() ? 0.6 : 1,
          }}
        >
          {saving ? tr('saving') : tr('saveQuestion')}
        </button>
        <button
          onClick={onCancel}
          style={{
            padding: '0.6rem 1.2rem', borderRadius: 10, fontWeight: 600, cursor: 'pointer',
            background: 'var(--overlay-1)', color: 'var(--text-secondary)',
            border: '1px solid var(--card-border)',
          }}
        >
          {tr('cancel')}
        </button>
      </div>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function QuizBuilder({ lessonId, lessonTitle }: QuizBuilderProps) {
  const t = useTranslations('ui.quizQuizBuilder');
  const [quiz, setQuiz]           = useState<Quiz | null>(null);
  const [loading, setLoading]     = useState(true);
  const [saving, setSaving]       = useState(false);
  const [error, setError]         = useState('');
  const [message, setMessage]     = useState('');

  // Quiz settings form
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [title, setTitle]               = useState('');
  const [description, setDescription]   = useState('');
  const [passScore, setPassScore]       = useState(70);
  const [timeLimit, setTimeLimit]       = useState('');
  const [maxAttempts, setMaxAttempts]   = useState(3);
  const [isGating, setIsGating]         = useState(true);
  const [drawCount, setDrawCount]       = useState('');
  const [shuffleQuestions, setShuffleQuestions] = useState(false);
  const [shuffleOptions, setShuffleOptions]     = useState(false);
  const [reviewMode, setReviewMode]     = useState<ReviewMode>('after_each_attempt');

  // Question form
  const [showQuestionForm, setShowQuestionForm] = useState(false);
  const [editingQuestion, setEditingQuestion]   = useState<QuizQuestion | null>(null);
  const [questionSaving, setQuestionSaving]     = useState(false);

  // QTI exchange
  const qtiInput = useRef<HTMLInputElement>(null);
  const [qtiBusy, setQtiBusy] = useState(false);
  const [qtiSkipped, setQtiSkipped] = useState<{ file: string; identifier: string | null; reason: string }[]>([]);

  // ── Load quiz ────────────────────────────────────────────────────────────
  async function loadQuiz() {
    setLoading(true);
    try {
      const res = await authFetch(`/api/quizzes/lesson/${lessonId}`);
      if (res.status === 404) { setQuiz(null); return; }
      if (!res.ok) throw new Error(t('failedToLoadQuiz'));
      const data: Quiz = await res.json();
      setQuiz(data);
      // Populate settings form
      setTitle(data.title);
      setDescription(data.description ?? '');
      setPassScore(data.pass_score);
      setTimeLimit(data.time_limit ? String(data.time_limit) : '');
      setMaxAttempts(data.max_attempts);
      setIsGating(data.is_gating);
      setDrawCount(data.questions_per_attempt ? String(data.questions_per_attempt) : '');
      setShuffleQuestions(!!data.shuffle_questions);
      setShuffleOptions(!!data.shuffle_options);
      setReviewMode(data.review_mode ?? 'after_each_attempt');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadQuiz(); }, [lessonId]);

  // ── QTI 3.0 export and import ───────────────────────────────────────────
  async function handleExportQti() {
    if (!quiz) return;
    setQtiBusy(true);
    setError('');
    try {
      const res = await authFetch(`/api/quizzes/${quiz.id}/qti`);
      if (!res.ok) throw new Error(t('theQuizCouldNot'));
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'quiz-qti3.zip';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('somethingWentWrong'));
    } finally {
      setQtiBusy(false);
    }
  }

  async function handleImportQti(file: File) {
    if (!quiz) return;
    setQtiBusy(true);
    setError('');
    setQtiSkipped([]);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await authFetch(`/api/quizzes/${quiz.id}/qti`, { method: 'POST', body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || t('theFileCouldNot'));
      setQtiSkipped(data.skipped ?? []);
      flash(`${data.imported} question${data.imported === 1 ? '' : 's'} added`);
      await loadQuiz();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('somethingWentWrong'));
    } finally {
      setQtiBusy(false);
      if (qtiInput.current) qtiInput.current.value = '';
    }
  }

  function flash(msg: string) {
    setMessage(msg);
    setTimeout(() => setMessage(''), 3000);
  }

  function poolSettings() {
    const draw = parseInt(drawCount);
    return {
      questions_per_attempt: Number.isFinite(draw) && draw > 0 ? draw : null,
      shuffle_questions: shuffleQuestions,
      shuffle_options: shuffleOptions,
      review_mode: reviewMode,
    };
  }

  // ── Create quiz ───────────────────────────────────────────────────────────
  async function handleCreateQuiz() {
    if (!title.trim()) return setError(t('pleaseEnterAQuiz'));
    setSaving(true);
    setError('');
    try {
      const res = await authFetch('/api/quizzes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lesson_id:    lessonId,
          title:        title.trim(),
          description:  description.trim() || undefined,
          pass_score:   passScore,
          time_limit:   timeLimit ? parseInt(timeLimit) : null,
          max_attempts: maxAttempts,
          is_gating:    isGating,
          ...poolSettings(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = Array.isArray(data.message) ? data.message.join(', ') : (data.message || 'Failed to create quiz');
        throw new Error(msg);
      }
      setQuiz(data);
      setSettingsOpen(false);
      flash('Quiz created!');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  // ── Update quiz settings ──────────────────────────────────────────────────
  async function handleUpdateQuiz() {
    if (!quiz) return;
    setSaving(true);
    setError('');
    try {
      const res = await authFetch(`/api/quizzes/${quiz.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title:        title.trim(),
          description:  description.trim() || undefined,
          pass_score:   passScore,
          time_limit:   timeLimit ? parseInt(timeLimit) : null,
          max_attempts: maxAttempts,
          is_gating:    isGating,
          ...poolSettings(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = Array.isArray(data.message) ? data.message.join(', ') : (data.message || 'Failed to update quiz');
        throw new Error(msg);
      }
      setQuiz(data);
      setSettingsOpen(false);
      flash('Settings saved!');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  // ── Delete quiz ───────────────────────────────────────────────────────────
  async function handleDeleteQuiz() {
    if (!quiz || !confirm(t('deleteThisEntireQuiz'))) return;
    setSaving(true);
    try {
      await authFetch(`/api/quizzes/${quiz.id}`, { method: 'DELETE' });
      setQuiz(null);
      setTitle('');
      flash('Quiz deleted');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  // ── Save question (add or update) ─────────────────────────────────────────
  async function handleSaveQuestion(formData: QuestionFormState) {

    if (!quiz) return;
    setQuestionSaving(true);
    setError('');
    try {
      const payload = {
        question:    formData.question.trim(),
        type:        formData.type,
        options:     formData.type === 'text' ? [] : formData.options.filter((o) => o.trim()),
        correct:     formData.correct,
        accepted_answers:
          formData.type === 'text'
            ? formData.accepted.split('\n').map((a) => a.trim()).filter(Boolean)
            : [],
        explanation: formData.explanation?.trim() || undefined,
        points:      formData.points,
      };

      let res: Response;
      if (editingQuestion) {
        res = await authFetch(`/api/quizzes/${quiz.id}/questions/${editingQuestion.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      } else {
        res = await authFetch(`/api/quizzes/${quiz.id}/questions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      }

      const data = await res.json();
      if (!res.ok) {
        const msg = Array.isArray(data.message) ? data.message.join(', ') : (data.message || 'Failed to save question');
        throw new Error(msg);
      }

      await loadQuiz(); // refresh to get updated order
      setShowQuestionForm(false);
      setEditingQuestion(null);
      flash(editingQuestion ? 'Question updated!' : 'Question added!');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setQuestionSaving(false);
    }
  }

  // ── Delete question ───────────────────────────────────────────────────────
  async function handleDeleteQuestion(questionId: string) {
    if (!quiz || !confirm(t('deleteThisQuestion'))) return;
    try {
      const res = await authFetch(`/api/quizzes/${quiz.id}/questions/${questionId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(t('failedToDeleteQuestion'));
      await loadQuiz();
      flash('Question deleted');
    } catch (e: any) {
      setError(e.message);
    }
  }

  // ── Reorder question ──────────────────────────────────────────────────────
  async function handleReorder(questionId: string, direction: 'up' | 'down') {
    if (!quiz) return;
    try {
      await authFetch(`/api/quizzes/${quiz.id}/questions/${questionId}/reorder?direction=${direction}`, {
        method: 'PATCH',
      });
      await loadQuiz();
    } catch (e: any) {
      setError(e.message);
    }
  }

  // ─── Render ────────────────────────────────────────────────────────────────

  const inputStyle: React.CSSProperties = {
    width: '100%', padding: '0.65rem 0.9rem', borderRadius: 10,
    background: 'var(--overlay-1)', border: '1px solid var(--card-border)',
    color: 'var(--text-primary)', fontSize: '0.9rem', outline: 'none', boxSizing: 'border-box',
  };

  const labelStyle: React.CSSProperties = {
    display: 'block', fontSize: '0.78rem', fontWeight: 700,
    color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '0.4rem',
  };

  if (loading) {
    return <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-muted)' }}>{t('loading')}</div>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', maxWidth: 800 }}>

      {/* Header */}
      <div style={{
        background: 'linear-gradient(135deg, rgba(12,59,46,0.4), rgba(21,128,90,0.2))',
        border: '1px solid rgba(12,59,46,0.5)', borderRadius: 18, padding: '1.5rem',
      }}>
        <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--highlight-text)', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: '0.3rem' }}>
          {t('quizBuilder')}
        </div>
        <h2 style={{ fontSize: '1.3rem', fontWeight: 800, fontFamily: 'Outfit, sans-serif', color: 'var(--text-primary)', marginBottom: '0.25rem' }}>
          {quiz ? quiz.title : t('noQuizYet')}
        </h2>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>{t('lesson', { lessonTitle: lessonTitle ?? '' })}</p>
        {quiz && (
          <div style={{ display: 'flex', gap: '0.6rem', marginTop: '0.75rem', flexWrap: 'wrap' }}>
            <span style={{ background: 'var(--overlay-2)', borderRadius: 7, padding: '0.3rem 0.7rem', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              {quiz.questions.length}{' '}{t('question2')}{quiz.questions.length !== 1 ? 's' : ''}
            </span>
            <span style={{ background: 'var(--overlay-2)', borderRadius: 7, padding: '0.3rem 0.7rem', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              {t('pass', { passScore: quiz.pass_score ?? '' })}
            </span>
            {quiz.time_limit && (
              <span style={{ background: 'var(--overlay-2)', borderRadius: 7, padding: '0.3rem 0.7rem', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                {t('min', { timeLimit: quiz.time_limit ?? '' })}
              </span>
            )}
            <span style={{ background: 'var(--overlay-2)', borderRadius: 7, padding: '0.3rem 0.7rem', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              {quiz.max_attempts === 0 ? t('unlimitedAttempts') : t('maxAttempts', { maxAttempts: quiz.max_attempts ?? '' })}
            </span>
            {quiz.is_gating && (
              <span style={{ background: 'rgba(253,224,71,0.1)', borderRadius: 7, padding: '0.3rem 0.7rem', fontSize: '0.78rem', color: 'var(--highlight-text)', border: '1px solid rgba(253,224,71,0.2)' }}>
                {t('gatingOn')}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Messages */}
      {message && (
        <div style={{ padding: '0.75rem 1rem', borderRadius: 10, background: 'rgba(34,197,94,0.12)', border: '1px solid rgba(34,197,94,0.3)', color: 'var(--success)', fontSize: '0.9rem', fontWeight: 600 }}>
          ✓ {message}
        </div>
      )}
      {error && (
        <div style={{ padding: '0.75rem 1rem', borderRadius: 10, background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.25)', color: 'var(--error)', fontSize: '0.9rem' }}>
          {error}
        </div>
      )}

      {/* Action buttons */}
      <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
        <button
          onClick={() => setSettingsOpen((o) => !o)}
          style={{
            padding: '0.55rem 1.15rem', borderRadius: 10, cursor: 'pointer',
            fontWeight: 600, fontSize: '0.88rem',
            background: settingsOpen ? 'rgba(12,59,46,0.4)' : 'rgba(255,255,255,0.06)',
            color: settingsOpen ? 'var(--highlight-text)' : 'var(--text-secondary)',
            border: settingsOpen ? '1px solid rgba(253,224,71,0.3)' : '1px solid rgba(255,255,255,0.1)',
          }}
        >
          ⚙️ {quiz ? t('quizSettings') : t('createQuiz')}
        </button>
        {quiz && (
          <>
            <button
              onClick={() => { setShowQuestionForm(true); setEditingQuestion(null); }}
              style={{
                padding: '0.55rem 1.15rem', borderRadius: 10, cursor: 'pointer',
                fontWeight: 600, fontSize: '0.88rem',
                background: 'linear-gradient(135deg, #0c3b2e, #15805a)',
                color: '#fde047', border: '1px solid rgba(253,224,71,0.3)',
              }}
            >
              {t('addQuestion')}
            </button>
            <button
              onClick={() => qtiInput.current?.click()}
              disabled={qtiBusy}
              title={t('addQuestionsFromA')}
              style={{
                padding: '0.55rem 1.15rem', borderRadius: 10, cursor: 'pointer',
                fontWeight: 600, fontSize: '0.88rem',
                background: 'var(--overlay-1)', color: 'var(--text-secondary)',
                border: '1px solid var(--card-border)',
              }}
            >
              {qtiBusy ? t('working') : t('importQti')}
            </button>
            <input
              ref={qtiInput}
              type="file"
              accept=".zip,.xml,application/zip,text/xml,application/xml"
              style={{ display: 'none' }}
              onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImportQti(f); }}
            />
            <button
              onClick={handleExportQti}
              disabled={qtiBusy || quiz.questions.length === 0}
              title={t('downloadTheQuestionsAs')}
              style={{
                padding: '0.55rem 1.15rem', borderRadius: 10, cursor: 'pointer',
                fontWeight: 600, fontSize: '0.88rem',
                background: 'var(--overlay-1)', color: 'var(--text-secondary)',
                border: '1px solid var(--card-border)',
              }}
            >
              {t('exportQti')}
            </button>
            <button
              onClick={handleDeleteQuiz}
              disabled={saving}
              style={{
                padding: '0.55rem 1.15rem', borderRadius: 10, cursor: 'pointer',
                fontWeight: 600, fontSize: '0.88rem',
                background: 'rgba(239,68,68,0.1)', color: 'var(--error)',
                border: '1px solid rgba(239,68,68,0.25)',
                marginInlineStart: 'auto',
              }}
            >
              {t('deleteQuiz')}
            </button>
          </>
        )}
      </div>

      {qtiSkipped.length > 0 && (
        <div role="status" style={{ padding: '0.75rem 1rem', borderRadius: 10, background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.25)', color: 'var(--warning)', fontSize: '0.85rem' }}>
          <strong>{t('qtiNotImported', { count: qtiSkipped.length })}</strong>
          <ul style={{ margin: '0.4rem 0 0', paddingInlineStart: '1.2rem' }}>
            {qtiSkipped.slice(0, 20).map((s, i) => (
              <li key={i}>{[s.identifier || s.file, s.reason].filter(Boolean).join(': ')}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Settings form */}
      {settingsOpen && (
        <div style={{
          background: 'var(--overlay-1)', border: '1px solid var(--card-border)',
          borderRadius: 16, padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem',
        }}>
          <div>
            <label htmlFor="quiz-quizbuilder-quiztitle" style={labelStyle}>{t('quizTitle')}</label>
            <input id="quiz-quizbuilder-quiztitle" type="text" placeholder={t('eGModule1')} value={title} onChange={(e) => setTitle(e.target.value)} style={inputStyle} />
          </div>
          <div>
            <label htmlFor="quiz-quizbuilder-descriptionoptional" style={labelStyle}>{t('descriptionOptional')}</label>
            <textarea id="quiz-quizbuilder-descriptionoptional" rows={2} placeholder={t('briefInstructionsForStudents')} value={description} onChange={(e) => setDescription(e.target.value)} style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit' }} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '1rem' }}>
            <div>
              <label htmlFor="quiz-quizbuilder-passscore" style={labelStyle}>{t('passScore')}</label>
              <input id="quiz-quizbuilder-passscore" type="number" min={0} max={100} value={passScore} onChange={(e) => setPassScore(parseInt(e.target.value) || 70)} style={inputStyle} />
            </div>
            <div>
              <label htmlFor="quiz-quizbuilder-timelimitminutes" style={labelStyle}>{t('timeLimitMinutes')}</label>
              <input id="quiz-quizbuilder-timelimitminutes" type="number" min={1} placeholder={t('noLimit')} value={timeLimit} onChange={(e) => setTimeLimit(e.target.value)} style={inputStyle} />
            </div>
            <div>
              <label htmlFor="quiz-quizbuilder-maxattempts0unlimited" style={labelStyle}>{t('maxAttempts0Unlimited')}</label>
              <input id="quiz-quizbuilder-maxattempts0unlimited" type="number" min={0} value={maxAttempts} onChange={(e) => setMaxAttempts(parseInt(e.target.value) || 0)} style={inputStyle} />
            </div>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', cursor: 'pointer' }}>
            <input type="checkbox" checked={isGating} onChange={(e) => setIsGating(e.target.checked)} style={{ width: 16, height: 16, accentColor: '#0c3b2e' }} />
            <span style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
              <strong>{t('requirePassing')}</strong>{' '}{t('toUnlockTheNext')}
            </span>
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
            <div>
              <label htmlFor="quiz-quizbuilder-questionsperattempt" style={labelStyle}>{t('questionsPerAttempt')}</label>
              <input id="quiz-quizbuilder-questionsperattempt" type="number" min={1} placeholder={t('allQuestions')} value={drawCount} onChange={(e) => setDrawCount(e.target.value)} style={inputStyle} />
              <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.3rem' }}>
                {t('eachAttemptDrawsThis')}
              </p>
            </div>
            <div>
              <label htmlFor="quiz-quizbuilder-showanswers" style={labelStyle}>{t('showAnswers')}</label>
              <select id="quiz-quizbuilder-showanswers" value={reviewMode} onChange={(e) => setReviewMode(e.target.value as ReviewMode)} style={inputStyle}>
                <option value="after_each_attempt">{t('afterEveryAttempt')}</option>
                <option value="after_passing">{t('onlyAfterPassing')}</option>
                <option value="after_last_attempt">{t('afterPassingOrThe')}</option>
                <option value="never">{t('never')}</option>
              </select>
            </div>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', cursor: 'pointer' }}>
            <input type="checkbox" checked={shuffleQuestions} onChange={(e) => setShuffleQuestions(e.target.checked)} style={{ width: 16, height: 16, accentColor: '#0c3b2e' }} />
            <span style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>{t('shuffleQuestionOrderFor')}</span>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', cursor: 'pointer' }}>
            <input type="checkbox" checked={shuffleOptions} onChange={(e) => setShuffleOptions(e.target.checked)} style={{ width: 16, height: 16, accentColor: '#0c3b2e' }} />
            <span style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>{t('shuffleAnswerOptionsMultiple')}</span>
          </label>
          <div style={{ display: 'flex', gap: '0.75rem' }}>
            <button
              onClick={quiz ? handleUpdateQuiz : handleCreateQuiz}
              disabled={saving || !title.trim()}
              style={{
                padding: '0.65rem 1.5rem', borderRadius: 10, fontWeight: 700, cursor: saving ? 'not-allowed' : 'pointer',
                background: 'linear-gradient(135deg, #0c3b2e, #15805a)',
                color: '#fde047', border: '1px solid rgba(253,224,71,0.3)',
                opacity: saving || !title.trim() ? 0.6 : 1,
              }}
            >
              {saving ? t('saving') : quiz ? t('saveSettings') : t('createQuiz')}
            </button>
            <button onClick={() => setSettingsOpen(false)} style={{ padding: '0.65rem 1.2rem', borderRadius: 10, cursor: 'pointer', background: 'var(--overlay-1)', color: 'var(--text-secondary)', border: '1px solid var(--card-border)', fontWeight: 600 }}>
              {t('cancel')}
            </button>
          </div>
        </div>
      )}

      {/* Add/Edit question form */}
      {showQuestionForm && (
        <QuestionForm
          initial={editingQuestion ? {
            question:    editingQuestion.question,
            type:        editingQuestion.type,
            options:     editingQuestion.options.length ? editingQuestion.options : ['', '', '', ''],
            correct:     editingQuestion.correct,
            accepted:    (editingQuestion.accepted_answers ?? []).join('\n'),
            explanation: editingQuestion.explanation ?? '',
            points:      editingQuestion.points,
          } : emptyQuestion()}
          onSave={handleSaveQuestion}
          onCancel={() => { setShowQuestionForm(false); setEditingQuestion(null); }}
          saving={questionSaving}
        />
      )}

      {/* Questions list */}
      {quiz && quiz.questions.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <h3 style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            {t('questions', { quizQuestionsCount: quiz.questions.length })}
          </h3>
          {quiz.questions.map((q, i) => (
            <div key={q.id} style={{
              background: 'var(--overlay-1)', border: '1px solid var(--card-border)',
              borderRadius: 14, padding: '1rem 1.25rem',
              display: 'flex', gap: '1rem', alignItems: 'flex-start',
            }}>
              {/* Position badge */}
              <div style={{
                width: 30, height: 30, borderRadius: '50%', flexShrink: 0,
                background: 'rgba(12,59,46,0.4)', border: '1px solid rgba(12,59,46,0.6)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: '0.8rem', fontWeight: 700, color: 'var(--highlight-text)',
              }}>
                {i + 1}
              </div>

              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.3rem', lineHeight: 1.4 }}>{q.question}</p>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', background: 'var(--overlay-1)', borderRadius: 6, padding: '0.2rem 0.5rem' }}>
                    {q.type === 'multiple_choice' ? t('typeShortChoice') : q.type === 'multiple_select' ? t('typeShortSelect') : q.type === 'true_false' ? t('typeShortTrueFalse') : t('text')}
                  </span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{q.points}{' '}{t('pt')}{q.points !== 1 ? 's' : ''}</span>
                  {q.explanation && <span style={{ fontSize: '0.75rem', color: 'var(--info)' }}>{t('hasExplanation')}</span>}
                </div>
              </div>

              {/* Reorder + Edit + Delete */}
              <div style={{ display: 'flex', gap: '0.4rem', flexShrink: 0 }}>
                <button onClick={() => handleReorder(q.id, 'up')} disabled={i === 0} title={t('moveUp')}
                  style={{ width: 28, height: 28, borderRadius: 7, border: '1px solid var(--card-border)', background: 'var(--overlay-1)', cursor: i === 0 ? 'not-allowed' : 'pointer', color: 'var(--text-muted)', opacity: i === 0 ? 0.3 : 1 }}>
                  ↑
                </button>
                <button onClick={() => handleReorder(q.id, 'down')} disabled={i === quiz.questions.length - 1} title={t('moveDown')}
                  style={{ width: 28, height: 28, borderRadius: 7, border: '1px solid var(--card-border)', background: 'var(--overlay-1)', cursor: i === quiz.questions.length - 1 ? 'not-allowed' : 'pointer', color: 'var(--text-muted)', opacity: i === quiz.questions.length - 1 ? 0.3 : 1 }}>
                  ↓
                </button>
                <button onClick={() => { setEditingQuestion(q); setShowQuestionForm(true); }} title={t('editQuestion')}
                  style={{ width: 28, height: 28, borderRadius: 7, border: '1px solid rgba(99,102,241,0.3)', background: 'rgba(99,102,241,0.1)', cursor: 'pointer', color: 'var(--info)', fontSize: '0.8rem' }}>
                  ✏
                </button>
                <button onClick={() => handleDeleteQuestion(q.id)} title={t('deleteQuestion')}
                  style={{ width: 28, height: 28, borderRadius: 7, border: '1px solid rgba(239,68,68,0.25)', background: 'rgba(239,68,68,0.1)', cursor: 'pointer', color: 'var(--error)', fontSize: '0.9rem' }}>
                  ×
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* How learners are doing (part 19) */}
      {quiz && quiz.questions.length > 0 && <QuizResults quizId={quiz.id} />}

      {/* Empty state */}
      {quiz && quiz.questions.length === 0 && !showQuestionForm && (
        <div style={{
          padding: '2.5rem', textAlign: 'center', color: 'var(--text-muted)',
          background: 'var(--overlay-1)', borderRadius: 14,
          border: '1px dashed var(--card-border)',
        }}>
          <div style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>❓</div>
          <p style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>{t('noQuestionsYet')}</p>
          <p style={{ fontSize: '0.85rem', marginTop: '0.35rem' }}>{t('clickAddQuestionTo')}</p>
        </div>
      )}
    </div>
  );
}
