'use client';

// Tag a course's lessons and quiz questions with skills (phase A), so learners' answers count
// toward the right skills and placement tests can tell which lessons a learner may skip.

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Tags } from 'lucide-react';
import { useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import SkillPicker from '@/components/practice/SkillPicker';
import { useAuth } from '@/context/AuthContext';
import { API, authFetch } from '@/lib/auth';
import type { SkillNode } from '@/lib/practice';

interface Tagged {
  course_id: string;
  lessons: {
    id: string;
    title: string;
    position: number;
    skill_ids: string[];
    quiz: { id: string; title: string; questions: { id: string; question: string; skill_ids: string[] }[] } | null;
  }[];
}

export default function CourseSkillsPage() {
  const t = useTranslations('pages.courseSkills');
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const { user, isLoading: authLoading } = useAuth();
  const [data, setData] = useState<Tagged | null>(null);
  const [skills, setSkills] = useState<SkillNode[]>([]);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) router.push(`/login?redirect=${encodeURIComponent(`/instructor/courses/${id}/skills`)}`);
  }, [authLoading, user, router, id]);

  const load = () => {
    setFailed(false);
    Promise.all([
      authFetch(`/api/skills/courses/${id}/tags`).then((r) => (r.ok ? r.json() : Promise.reject(r))),
      fetch(`${API}/api/skills`).then((r) => (r.ok ? r.json() : Promise.reject(r))),
    ])
      .then(([tags, map]) => {
        setData(tags);
        setSkills(map.skills ?? []);
      })
      .catch(() => setFailed(true));
  };
  useEffect(() => { if (user) load(); }, [user]);

  const save = async (kind: 'lessons' | 'questions', targetId: string, ids: string[], label: string) => {
    setBusy(targetId);
    setNotice('');
    try {
      const res = await authFetch(`/api/skills/${kind}/${targetId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ skill_ids: ids }),
      });
      if (!res.ok) throw new Error();
      setData((d) => d && {
        ...d,
        lessons: d.lessons.map((l) =>
          kind === 'lessons' && l.id === targetId
            ? { ...l, skill_ids: ids }
            : l.quiz && kind === 'questions'
              ? { ...l, quiz: { ...l.quiz, questions: l.quiz.questions.map((q) => (q.id === targetId ? { ...q, skill_ids: ids } : q)) } }
              : l,
        ),
      });
      setNotice(t('saved', { title: label }));
    } catch {
      setNotice(t('saveFailed'));
    } finally {
      setBusy(null);
    }
  };

  if (authLoading || (!data && !failed)) return <PageTemplate><LoadingState /></PageTemplate>;

  return (
    <PageTemplate>
      <div style={{ maxWidth: 900, margin: '0 auto', padding: '2rem 1rem 3rem' }}>
        <p style={{ margin: '0 0 0.4rem' }}>
          <Link href={`/instructor/courses/${id}`} style={{ color: 'var(--accent-text)', fontWeight: 700 }}>{t('back')}</Link>
        </p>
        <h1 style={{ fontSize: 'clamp(1.5rem, 3vw, 2rem)', fontWeight: 800, margin: '0 0 0.25rem', display: 'flex', alignItems: 'center', gap: 10 }}>
          <Tags aria-hidden="true" size={24} /> {t('title')}
        </h1>
        <p style={{ color: 'var(--text-secondary)', margin: '0 0 0.5rem' }}>{t('intro')}</p>
        <p style={{ margin: '0 0 1rem' }}>
          <Link href="/instructor/question-banks" style={{ color: 'var(--accent-text)', fontWeight: 700 }}>{t('banksLink')}</Link>
        </p>
        <p role="status" aria-live="polite" style={{ minHeight: '1.25rem', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>{notice}</p>

        {failed || !data ? (
          <ErrorState onRetry={load} />
        ) : data.lessons.length === 0 ? (
          <p>{t('noLessons')}</p>
        ) : (
          data.lessons.map((l) => (
            <LessonTags key={l.id} lesson={l} skills={skills} busy={busy} onSave={save} />
          ))
        )}
      </div>
    </PageTemplate>
  );
}

function LessonTags({
  lesson,
  skills,
  busy,
  onSave,
}: {
  lesson: Tagged['lessons'][number];
  skills: SkillNode[];
  busy: string | null;
  onSave: (kind: 'lessons' | 'questions', id: string, ids: string[], label: string) => void;
}) {
  const t = useTranslations('pages.courseSkills');
  const [ids, setIds] = useState(lesson.skill_ids);
  const [qIds, setQIds] = useState<Record<string, string[]>>(
    Object.fromEntries((lesson.quiz?.questions ?? []).map((q) => [q.id, q.skill_ids])),
  );
  return (
    <section aria-label={lesson.title} style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 14, padding: '1rem', marginBottom: '1rem' }}>
      <h2 style={{ fontSize: '1.05rem', fontWeight: 800, margin: '0 0 0.75rem' }}>{t('lessonHeading', { n: lesson.position, title: lesson.title })}</h2>
      <SkillPicker skills={skills} selected={ids} onChange={setIds} label={t('lessonSkills')} />
      <button className="btn-ghost" style={{ marginTop: 8 }} disabled={busy === lesson.id}
        onClick={() => onSave('lessons', lesson.id, ids, lesson.title)}>
        {t('saveLesson')}
      </button>
      {lesson.quiz && lesson.quiz.questions.length > 0 && (
        <details style={{ marginTop: '1rem' }}>
          <summary style={{ cursor: 'pointer', fontWeight: 700 }}>{t('quizQuestions', { count: lesson.quiz.questions.length })}</summary>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>{t('quizHint')}</p>
          {lesson.quiz.questions.map((q, i) => (
            <div key={q.id} style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '0.75rem', marginTop: '0.75rem' }}>
              <p style={{ margin: '0 0 0.5rem', fontWeight: 600 }}>{i + 1}. {q.question}</p>
              <SkillPicker skills={skills} selected={qIds[q.id] ?? []}
                onChange={(v) => setQIds((m) => ({ ...m, [q.id]: v }))} label={t('questionSkills')} />
              <button className="btn-ghost" style={{ marginTop: 8 }} disabled={busy === q.id}
                onClick={() => onSave('questions', q.id, qIds[q.id] ?? [], t('questionN', { n: i + 1 }))}>
                {t('saveQuestion')}
              </button>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
