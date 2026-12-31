'use client';

// Edit one question bank (phase A): add questions one by one or as a JSON list, tag each with a
// skill, publish the bank.

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import SkillPicker, { useSkillPath } from '@/components/practice/SkillPicker';
import { useAuth } from '@/context/AuthContext';
import { API, authFetch } from '@/lib/auth';
import type { SkillNode } from '@/lib/practice';

type QType = 'multiple_choice' | 'multiple_select' | 'true_false' | 'text';

interface BankQ {
  id: string;
  skill_id: string | null;
  type: QType;
  stem: string;
  options: string[];
  correct: string;
  accepted_answers: string[];
  explanation: string | null;
  difficulty: number;
  status: string;
}

interface Bank {
  id: string;
  title: string;
  status: string;
  purpose: string;
  source: string | null;
  questions: BankQ[];
}

const input: React.CSSProperties = {
  width: '100%', padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid var(--card-border)',
  background: 'var(--bg-surface)', color: 'var(--text-primary)',
};
const card: React.CSSProperties = {
  background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 14, padding: '1rem', marginBottom: '1rem',
};

export default function BankEditorPage() {
  const t = useTranslations('pages.questionBanks');
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const { user, isLoading: authLoading } = useAuth();
  const [bank, setBank] = useState<Bank | null>(null);
  const [skills, setSkills] = useState<SkillNode[]>([]);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const path = useSkillPath(skills);

  // New question form
  const [type, setType] = useState<QType>('multiple_choice');
  const [stem, setStem] = useState('');
  const [options, setOptions] = useState(['', '', '', '']);
  const [correct, setCorrect] = useState<number[]>([]);
  const [textAnswer, setTextAnswer] = useState('');
  const [tfAnswer, setTfAnswer] = useState('0');
  const [explanation, setExplanation] = useState('');
  const [difficulty, setDifficulty] = useState(0);
  const [skillIds, setSkillIds] = useState<string[]>([]);
  const [json, setJson] = useState('');

  useEffect(() => {
    if (!authLoading && !user) router.push(`/login?redirect=${encodeURIComponent(`/instructor/question-banks/${id}`)}`);
  }, [authLoading, user, router, id]);

  const load = () => {
    setFailed(false);
    Promise.all([
      authFetch(`/api/question-banks/${id}`).then((r) => (r.ok ? r.json() : Promise.reject(r))),
      fetch(`${API}/api/skills`).then((r) => (r.ok ? r.json() : { skills: [] })),
    ])
      .then(([b, m]) => { setBank(b); setSkills(m.skills ?? []); })
      .catch(() => setFailed(true));
  };
  useEffect(() => { if (user) load(); }, [user]);

  const call = async (path: string, method: string, body?: unknown) => {
    setBusy(true);
    setNotice('');
    try {
      const res = await authFetch(path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(typeof data?.message === 'string' ? data.message : '');
      return data;
    } catch (err) {
      setNotice((err as Error).message || t('saveFailed'));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const setStatus = async (status: string) => {
    const r = await call(`/api/question-banks/${id}`, 'PATCH', { status });
    if (r) { setBank((b) => b && { ...b, status }); setNotice(t(`statusChanged.${status}`)); }
  };

  const addQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    const body: Record<string, unknown> = {
      type, stem, explanation: explanation || null, difficulty, skill_id: skillIds[0] ?? null,
    };
    if (type === 'text') body.correct = textAnswer;
    else if (type === 'true_false') body.correct = tfAnswer;
    else {
      const opts = options.map((o) => o.trim()).filter(Boolean);
      body.options = opts;
      body.correct = type === 'multiple_select' ? [...correct].sort().join(',') : String(correct[0] ?? '');
    }
    const r = await call(`/api/question-banks/${id}/questions`, 'POST', body);
    if (r) {
      setBank((b) => b && { ...b, questions: [...b.questions, r] });
      setStem(''); setOptions(['', '', '', '']); setCorrect([]); setTextAnswer(''); setExplanation('');
      setNotice(t('questionAdded'));
    }
  };

  const importJson = async () => {
    let parsed: unknown;
    try { parsed = JSON.parse(json); } catch { setNotice(t('jsonInvalid')); return; }
    const questions = Array.isArray(parsed) ? parsed : (parsed as { questions?: unknown })?.questions;
    if (!Array.isArray(questions)) { setNotice(t('jsonInvalid')); return; }
    const r = await call(`/api/question-banks/${id}/import`, 'POST', { questions });
    if (r) { setJson(''); setNotice(t('imported', { count: r.created })); load(); }
  };

  const remove = async (q: BankQ) => {
    if (!window.confirm(t('confirmDelete'))) return;
    const r = await call(`/api/question-banks/questions/${q.id}`, 'DELETE');
    if (r) {
      setBank((b) => b && {
        ...b,
        questions: r.deleted ? b.questions.filter((x) => x.id !== q.id) : b.questions.map((x) => (x.id === q.id ? { ...x, status: 'retired' } : x)),
      });
      setNotice(r.deleted ? t('deleted') : t('retired'));
    }
  };

  if (authLoading || (!bank && !failed)) return <PageTemplate><LoadingState /></PageTemplate>;
  if (failed || !bank) return <PageTemplate><div style={{ maxWidth: 900, margin: '0 auto', padding: '2rem 1rem' }}><ErrorState onRetry={load} /></div></PageTemplate>;

  return (
    <PageTemplate>
      <div style={{ maxWidth: 900, margin: '0 auto', padding: '2rem 1rem 3rem' }}>
        <p style={{ margin: '0 0 0.4rem' }}>
          <Link href="/instructor/question-banks" style={{ color: 'var(--accent-text)', fontWeight: 700 }}>{t('backToBanks')}</Link>
        </p>
        <h1 style={{ fontSize: 'clamp(1.4rem, 3vw, 1.9rem)', fontWeight: 800, margin: '0 0 0.25rem' }}>{bank.title}</h1>
        <p style={{ margin: '0 0 0.75rem', color: 'var(--text-secondary)' }}>
          {t(`status.${bank.status}`)} · {t(`purposeShort.${bank.purpose}`)} · {t('questionCount', { count: bank.questions.length })}
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: '0.75rem' }}>
          {bank.status !== 'published' && <button className="btn-primary" disabled={busy} onClick={() => setStatus('published')}>{t('publish')}</button>}
          {bank.status === 'published' && <button className="btn-ghost" disabled={busy} onClick={() => setStatus('draft')}>{t('unpublish')}</button>}
          {bank.status !== 'archived' && <button className="btn-ghost" disabled={busy} onClick={() => setStatus('archived')}>{t('archive')}</button>}
        </div>
        <p role="status" aria-live="polite" style={{ minHeight: '1.25rem', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>{notice}</p>

        <form onSubmit={addQuestion} style={card}>
          <h2 style={{ fontSize: '1.05rem', fontWeight: 800, margin: '0 0 0.75rem' }}>{t('addQuestion')}</h2>
          <div style={{ display: 'grid', gap: 10 }}>
            <div>
              <label htmlFor="q-type" style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('type')}</label>
              <select id="q-type" value={type} onChange={(e) => { setType(e.target.value as QType); setCorrect([]); }} style={input}>
                <option value="multiple_choice">{t('types.multiple_choice')}</option>
                <option value="multiple_select">{t('types.multiple_select')}</option>
                <option value="true_false">{t('types.true_false')}</option>
                <option value="text">{t('types.text')}</option>
              </select>
            </div>
            <div>
              <label htmlFor="q-stem" style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('stem')}</label>
              <textarea id="q-stem" value={stem} onChange={(e) => setStem(e.target.value)} required rows={3} style={input} />
            </div>
            {(type === 'multiple_choice' || type === 'multiple_select') && (
              <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
                <legend style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('optionsLegend')}</legend>
                {options.map((o, i) => (
                  <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6 }}>
                    <input type={type === 'multiple_select' ? 'checkbox' : 'radio'} name="q-correct" checked={correct.includes(i)}
                      aria-label={t('markCorrect', { n: i + 1 })}
                      onChange={() => setCorrect((c) => (type === 'multiple_select' ? (c.includes(i) ? c.filter((x) => x !== i) : [...c, i]) : [i]))} />
                    <label htmlFor={`q-opt-${i}`} className="sr-only">{t('optionN', { n: i + 1 })}</label>
                    <input id={`q-opt-${i}`} value={o} onChange={(e) => setOptions((all) => all.map((x, j) => (j === i ? e.target.value : x)))}
                      placeholder={t('optionN', { n: i + 1 })} style={input} />
                  </div>
                ))}
              </fieldset>
            )}
            {type === 'true_false' && (
              <div>
                <label htmlFor="q-tf" style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('correctAnswer')}</label>
                <select id="q-tf" value={tfAnswer} onChange={(e) => setTfAnswer(e.target.value)} style={input}>
                  <option value="0">{t('true')}</option>
                  <option value="1">{t('false')}</option>
                </select>
              </div>
            )}
            {type === 'text' && (
              <div>
                <label htmlFor="q-text" style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('correctAnswer')}</label>
                <input id="q-text" value={textAnswer} onChange={(e) => setTextAnswer(e.target.value)} required style={input} />
              </div>
            )}
            <div>
              <label htmlFor="q-expl" style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('explanation')}</label>
              <textarea id="q-expl" value={explanation} onChange={(e) => setExplanation(e.target.value)} rows={2} style={input} />
            </div>
            <div>
              <label htmlFor="q-diff" style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('difficulty')}</label>
              <select id="q-diff" value={difficulty} onChange={(e) => setDifficulty(Number(e.target.value))} style={input}>
                <option value={-1.5}>{t('difficultyEasy')}</option>
                <option value={0}>{t('difficultyMedium')}</option>
                <option value={1.5}>{t('difficultyHard')}</option>
              </select>
            </div>
            <SkillPicker skills={skills} selected={skillIds} onChange={setSkillIds} label={t('skill')} single />
            <div><button className="btn-primary" type="submit" disabled={busy}>{t('add')}</button></div>
          </div>
        </form>

        <details style={card}>
          <summary style={{ cursor: 'pointer', fontWeight: 800 }}>{t('importTitle')}</summary>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{t('importHint')}</p>
          <label htmlFor="q-json" className="sr-only">{t('importTitle')}</label>
          <textarea id="q-json" value={json} onChange={(e) => setJson(e.target.value)} rows={6} style={{ ...input, fontFamily: 'monospace', fontSize: '0.8rem' }} />
          <button className="btn-ghost" style={{ marginTop: 8 }} disabled={busy || !json.trim()} onClick={importJson}>{t('import')}</button>
        </details>

        <h2 style={{ fontSize: '1.1rem', fontWeight: 800, margin: '1.25rem 0 0.5rem' }}>{t('questionsTitle')}</h2>
        {bank.questions.length === 0 ? (
          <p style={{ color: 'var(--text-secondary)' }}>{t('noQuestions')}</p>
        ) : (
          <ol style={{ margin: 0, paddingLeft: '1.25rem', display: 'grid', gap: 10 }}>
            {bank.questions.map((q) => (
              <li key={q.id} style={{ opacity: q.status === 'retired' ? 0.6 : 1 }}>
                <div style={{ fontWeight: 600, whiteSpace: 'pre-wrap' }}>{q.stem}</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  {t(`types.${q.type}`)} · {q.skill_id ? path(q.skill_id) : t('noSkill')} · {t(`qStatus.${q.status}`)}
                </div>
                {q.status !== 'retired' && (
                  <button className="btn-ghost" style={{ marginTop: 4, fontSize: '0.8rem', padding: '0.25rem 0.6rem' }}
                    onClick={() => remove(q)} aria-label={t('deleteQuestion', { n: bank.questions.indexOf(q) + 1 })}>{t('delete')}</button>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
    </PageTemplate>
  );
}
