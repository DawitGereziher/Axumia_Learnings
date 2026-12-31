'use client';

// Instructor AI helper (phase B, docs/AI_TUTOR.md): drafts practice questions, a lesson summary
// and Amharic captions from a lesson's own text, and suggests whether a written answer is right.
// Everything is a draft: nothing is saved until the instructor presses a save button.

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Sparkles } from 'lucide-react';
import { useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';

interface Lesson {
  id: string;
  title: string;
  position: number;
  quiz: { id: string; title: string; questions: { id: string; question: string }[] } | null;
}
interface Draft { type: 'multiple_choice'; stem: string; options: string[]; correct: string; explanation: string }
interface Bank { id: string; title: string; course_id: string | null }

const card: React.CSSProperties = {
  background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.25rem', marginBottom: '1rem',
};
const field: React.CSSProperties = {
  padding: '0.55rem 0.7rem', borderRadius: 8, border: '1px solid var(--card-border)', background: 'var(--bg-surface)', color: 'var(--text-primary)', font: 'inherit',
};

export default function CourseAiHelperPage() {
  const t = useTranslations('pages.aiHelper');
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const { user, isLoading: authLoading } = useAuth();
  const [lessons, setLessons] = useState<Lesson[] | null>(null);
  const [banks, setBanks] = useState<Bank[]>([]);
  const [failed, setFailed] = useState(false);
  const [lessonId, setLessonId] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [live, setLive] = useState<boolean | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [bankId, setBankId] = useState('');
  const [summary, setSummary] = useState('');
  const [captions, setCaptions] = useState<{ vtt: string; translated: boolean } | null>(null);
  const [questionId, setQuestionId] = useState('');
  const [answer, setAnswer] = useState('');
  const [verdict, setVerdict] = useState<{ verdict: string; feedback: string } | null>(null);

  useEffect(() => {
    if (!authLoading && !user) router.push(`/login?redirect=${encodeURIComponent(`/instructor/courses/${id}/ai`)}`);
  }, [authLoading, user, router, id]);

  useEffect(() => {
    if (!user) return;
    Promise.all([
      authFetch(`/api/skills/courses/${id}/tags`).then((r) => (r.ok ? r.json() : Promise.reject(r))),
      authFetch('/api/question-banks').then((r) => (r.ok ? r.json() : [])),
    ])
      .then(([tagged, b]: [{ lessons: Lesson[] }, Bank[] | { items?: Bank[] }]) => {
        setLessons(tagged.lessons);
        if (tagged.lessons[0]) setLessonId(tagged.lessons[0].id);
        const list = Array.isArray(b) ? b : b.items ?? [];
        const mine = list.filter((x) => x.course_id === id);
        setBanks(mine);
        if (mine[0]) setBankId(mine[0].id);
      })
      .catch(() => setFailed(true));
  }, [user, id]);

  const lesson = lessons?.find((l) => l.id === lessonId) ?? null;

  const call = async (key: string, path: string, body: unknown = {}) => {
    setBusy(key);
    setNotice('');
    try {
      const res = await authFetch(path, { method: 'POST', body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice(json?.code === 'LESSON_TOO_SHORT' ? t('tooShort')
          : json?.code === 'AI_DAILY_LIMIT' || json?.code === 'AI_BUDGET_REACHED' ? t('limit')
          : typeof json?.message === 'string' ? json.message : t('failed'));
        return null;
      }
      if (typeof json.live === 'boolean') setLive(json.live);
      return json;
    } finally {
      setBusy(null);
    }
  };

  const draftQuestions = async () => {
    const r = await call('questions', `/api/copilot/lessons/${lessonId}/questions`, { count: 5 });
    if (r) setDrafts(r.drafts);
  };

  const saveDraft = async (d: Draft, i: number) => {
    if (!bankId) return;
    setBusy(`save-${i}`);
    const res = await authFetch(`/api/question-banks/${bankId}/questions`, {
      method: 'POST',
      body: JSON.stringify({ type: d.type, stem: d.stem, options: d.options, correct: d.correct, explanation: d.explanation, status: 'draft' }),
    });
    setBusy(null);
    if (res.ok) {
      setDrafts((list) => list.filter((_, k) => k !== i));
      setNotice(t('savedToBank'));
    } else setNotice(t('failed'));
  };

  const draftSummary = async () => {
    const r = await call('summary', `/api/copilot/lessons/${lessonId}/summary`);
    if (r) setSummary(r.draft);
  };

  const draftCaptions = async () => {
    const r = await call('captions', `/api/copilot/lessons/${lessonId}/captions/translate`);
    if (r) setCaptions({ vtt: r.vtt, translated: r.translated });
  };

  const saveCaptions = async () => {
    if (!captions) return;
    setBusy('save-captions');
    const form = new FormData();
    form.append('kind', 'captions');
    form.append('language', 'am');
    form.append('label', 'አማርኛ');
    form.append('file', new Blob([captions.vtt], { type: 'text/vtt' }), 'am.vtt');
    const res = await authFetch(`/api/courses/lessons/${lessonId}/tracks`, { method: 'POST', body: form });
    setBusy(null);
    setNotice(res.ok ? t('captionsSaved') : t('failed'));
    if (res.ok) setCaptions(null);
  };

  const suggest = async () => {
    const r = await call('grade', '/api/copilot/grade-suggestion', { question_id: questionId, answer });
    if (r) setVerdict({ verdict: r.verdict, feedback: r.feedback });
  };

  if (authLoading || (!lessons && !failed)) return <PageTemplate><LoadingState /></PageTemplate>;
  if (failed || !lessons) return <PageTemplate><ErrorState /></PageTemplate>;

  return (
    <PageTemplate>
      <div style={{ maxWidth: 860, margin: '0 auto', padding: '2rem 1rem' }}>
        <Link href={`/instructor/courses/${id}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)', textDecoration: 'none', marginBottom: '1rem' }}>
          <ArrowLeft aria-hidden="true" size={16} /> {t('back')}
        </Link>
        <h1 style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '1.6rem', margin: '0 0 0.5rem' }}>
          <Sparkles aria-hidden="true" size={24} /> {t('title')}
        </h1>
        <p style={{ color: 'var(--text-secondary)', margin: '0 0 1.25rem' }}>{t('intro')}</p>
        {live === false && <p style={{ color: 'var(--warning)', fontSize: '0.88rem' }}>{t('practiceMode')}</p>}

        <div style={card}>
          <label style={{ display: 'grid', gap: 6, fontWeight: 600 }}>
            {t('lesson')}
            <select value={lessonId} onChange={(e) => { setLessonId(e.target.value); setDrafts([]); setSummary(''); setCaptions(null); setVerdict(null); setQuestionId(''); }} style={field}>
              {lessons.map((l) => <option key={l.id} value={l.id}>{l.position}. {l.title}</option>)}
            </select>
          </label>
        </div>

        {notice && <p role="status" style={{ color: 'var(--text-secondary)' }}>{notice}</p>}

        <section style={card} aria-labelledby="ai-questions">
          <h2 id="ai-questions" style={{ margin: '0 0 0.5rem', fontSize: '1.1rem' }}>{t('questionsTitle')}</h2>
          <p style={{ margin: '0 0 0.75rem', color: 'var(--text-secondary)' }}>{t('questionsIntro')}</p>
          <button type="button" className="btn-primary" disabled={!lessonId || busy !== null} onClick={draftQuestions}>
            {busy === 'questions' ? t('working') : t('draftQuestions')}
          </button>
          {drafts.length > 0 && (
            <>
              {banks.length > 0 ? (
                <label style={{ display: 'grid', gap: 6, margin: '1rem 0 0.5rem' }}>
                  {t('saveTo')}
                  <select value={bankId} onChange={(e) => setBankId(e.target.value)} style={field}>
                    {banks.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
                  </select>
                </label>
              ) : (
                <p style={{ color: 'var(--text-secondary)', margin: '1rem 0 0.5rem' }}>
                  {t('noBank')} <Link href="/instructor/question-banks">{t('makeBank')}</Link>
                </p>
              )}
              <ol style={{ paddingInlineStart: '1.25rem', display: 'grid', gap: '0.75rem' }}>
                {drafts.map((d, i) => (
                  <li key={`${i}-${d.stem}`}>
                    <p style={{ margin: '0 0 0.25rem', fontWeight: 600 }}>{d.stem}</p>
                    <ul style={{ margin: '0 0 0.25rem', paddingInlineStart: '1.1rem' }}>
                      {d.options.map((o, k) => (
                        <li key={k} style={{ color: String(k) === d.correct ? 'var(--success)' : 'var(--text-primary)' }}>
                          {o}{String(k) === d.correct ? ` (${t('correct')})` : ''}
                        </li>
                      ))}
                    </ul>
                    {bankId && (
                      <button type="button" className="btn-ghost" disabled={busy !== null} onClick={() => saveDraft(d, i)}>
                        {t('saveDraft')}
                      </button>
                    )}
                  </li>
                ))}
              </ol>
            </>
          )}
        </section>

        <section style={card} aria-labelledby="ai-summary">
          <h2 id="ai-summary" style={{ margin: '0 0 0.5rem', fontSize: '1.1rem' }}>{t('summaryTitle')}</h2>
          <button type="button" className="btn-primary" disabled={!lessonId || busy !== null} onClick={draftSummary}>
            {busy === 'summary' ? t('working') : t('draftSummary')}
          </button>
          {summary && (
            <label style={{ display: 'grid', gap: 6, marginTop: '0.75rem' }}>
              {t('summaryEdit')}
              <textarea value={summary} onChange={(e) => setSummary(e.target.value)} rows={6} style={field} />
            </label>
          )}
        </section>

        <section style={card} aria-labelledby="ai-captions">
          <h2 id="ai-captions" style={{ margin: '0 0 0.5rem', fontSize: '1.1rem' }}>{t('captionsTitle')}</h2>
          <p style={{ margin: '0 0 0.75rem', color: 'var(--text-secondary)' }}>{t('captionsIntro')}</p>
          <button type="button" className="btn-primary" disabled={!lessonId || busy !== null} onClick={draftCaptions}>
            {busy === 'captions' ? t('working') : t('draftCaptions')}
          </button>
          {captions && (
            <>
              {!captions.translated && <p style={{ color: 'var(--warning)', fontSize: '0.88rem' }}>{t('notTranslated')}</p>}
              <label style={{ display: 'grid', gap: 6, marginTop: '0.75rem' }}>
                {t('captionsEdit')}
                <textarea value={captions.vtt} onChange={(e) => setCaptions({ ...captions, vtt: e.target.value })} rows={10} style={{ ...field, fontFamily: 'monospace', fontSize: '0.85rem' }} />
              </label>
              <button type="button" className="btn-primary" style={{ marginTop: '0.5rem' }} disabled={busy !== null} onClick={saveCaptions}>
                {t('saveCaptions')}
              </button>
            </>
          )}
        </section>

        <section style={card} aria-labelledby="ai-grade">
          <h2 id="ai-grade" style={{ margin: '0 0 0.5rem', fontSize: '1.1rem' }}>{t('gradeTitle')}</h2>
          <p style={{ margin: '0 0 0.75rem', color: 'var(--text-secondary)' }}>{t('gradeIntro')}</p>
          {lesson?.quiz && lesson.quiz.questions.length > 0 ? (
            <div style={{ display: 'grid', gap: '0.6rem' }}>
              <label style={{ display: 'grid', gap: 6 }}>
                {t('question')}
                <select value={questionId} onChange={(e) => { setQuestionId(e.target.value); setVerdict(null); }} style={field}>
                  <option value="">{t('pickQuestion')}</option>
                  {lesson.quiz.questions.map((q) => <option key={q.id} value={q.id}>{q.question}</option>)}
                </select>
              </label>
              <label style={{ display: 'grid', gap: 6 }}>
                {t('answer')}
                <textarea value={answer} onChange={(e) => setAnswer(e.target.value)} rows={3} maxLength={2000} style={field} />
              </label>
              <div>
                <button type="button" className="btn-primary" disabled={!questionId || !answer.trim() || busy !== null} onClick={suggest}>
                  {busy === 'grade' ? t('working') : t('suggest')}
                </button>
              </div>
              {verdict && (
                <p role="status" style={{ margin: 0 }}>
                  <strong>{t(`verdict.${['likely_correct', 'likely_wrong'].includes(verdict.verdict) ? verdict.verdict : 'unsure'}`)}</strong>
                  {verdict.feedback ? ` ${verdict.feedback}` : ''}
                </p>
              )}
            </div>
          ) : (
            <p style={{ color: 'var(--text-secondary)', margin: 0 }}>{t('noQuiz')}</p>
          )}
        </section>
      </div>
    </PageTemplate>
  );
}
