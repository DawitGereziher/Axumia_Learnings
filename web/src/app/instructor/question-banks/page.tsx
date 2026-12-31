'use client';

// Practice question banks (phase A): instructors make one per course; staff make public ones.

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Library } from 'lucide-react';
import { useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';

interface Bank {
  id: string;
  title: string;
  status: string;
  purpose: string;
  course_id: string | null;
  subject: string | null;
  grade: number | null;
  _count: { questions: number };
}

interface MyCourse { id: string; title: string }

const input: React.CSSProperties = {
  width: '100%', padding: '0.55rem 0.7rem', borderRadius: 8, border: '1px solid var(--card-border)',
  background: 'var(--bg-surface)', color: 'var(--text-primary)',
};

export default function QuestionBanksPage() {
  const t = useTranslations('pages.questionBanks');
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const [banks, setBanks] = useState<Bank[] | null>(null);
  const [courses, setCourses] = useState<MyCourse[]>([]);
  const [failed, setFailed] = useState(false);
  const [title, setTitle] = useState('');
  const [courseId, setCourseId] = useState('');
  const [purpose, setPurpose] = useState('practice');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const isAdmin = user?.role === 'admin';

  useEffect(() => {
    if (!authLoading && !user) router.push('/login?redirect=%2Finstructor%2Fquestion-banks');
  }, [authLoading, user, router]);

  const load = () => {
    setFailed(false);
    authFetch('/api/question-banks')
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then(setBanks)
      .catch(() => setFailed(true));
    authFetch('/api/courses/instructor/mine')
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => setCourses(Array.isArray(d) ? d : d?.data ?? []))
      .catch(() => setCourses([]));
  };
  useEffect(() => { if (user) load(); }, [user]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    if (!courseId && !isAdmin) { setNotice(t('chooseCourse')); return; }
    setBusy(true);
    setNotice('');
    try {
      const res = await authFetch('/api/question-banks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: title.trim(), course_id: courseId || null, purpose }),
      });
      if (!res.ok) throw new Error();
      const bank = await res.json();
      router.push(`/instructor/question-banks/${bank.id}`);
    } catch {
      setNotice(t('createFailed'));
    } finally {
      setBusy(false);
    }
  };

  if (authLoading || (!banks && !failed)) return <PageTemplate><LoadingState /></PageTemplate>;
  const courseTitle = (cid: string | null) => courses.find((c) => c.id === cid)?.title;

  return (
    <PageTemplate>
      <div style={{ maxWidth: 900, margin: '0 auto', padding: '2rem 1rem 3rem' }}>
        <h1 style={{ fontSize: 'clamp(1.5rem, 3vw, 2rem)', fontWeight: 800, margin: '0 0 0.25rem', display: 'flex', alignItems: 'center', gap: 10 }}>
          <Library aria-hidden="true" size={26} /> {t('title')}
        </h1>
        <p style={{ color: 'var(--text-secondary)', margin: '0 0 1.25rem' }}>{t('intro')}</p>

        <form onSubmit={create} style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 14, padding: '1rem', marginBottom: '1.25rem', display: 'grid', gap: 10 }}>
          <h2 style={{ fontSize: '1.05rem', fontWeight: 800, margin: 0 }}>{t('newBank')}</h2>
          <div>
            <label htmlFor="bank-title" style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('bankTitle')}</label>
            <input id="bank-title" value={title} onChange={(e) => setTitle(e.target.value)} style={input} maxLength={200} required />
          </div>
          <div>
            <label htmlFor="bank-course" style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('course')}</label>
            <select id="bank-course" value={courseId} onChange={(e) => setCourseId(e.target.value)} style={input}>
              <option value="">{isAdmin ? t('everyone') : t('chooseCourse')}</option>
              {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="bank-purpose" style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('purpose')}</label>
            <select id="bank-purpose" value={purpose} onChange={(e) => setPurpose(e.target.value)} style={input}>
              <option value="practice">{t('purposePractice')}</option>
              <option value="exam">{t('purposeExam')}</option>
            </select>
          </div>
          <div><button className="btn-primary" type="submit" disabled={busy}>{t('create')}</button></div>
          <p role="status" aria-live="polite" style={{ margin: 0, minHeight: '1rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{notice}</p>
        </form>

        {failed || !banks ? (
          <ErrorState onRetry={load} />
        ) : banks.length === 0 ? (
          <EmptyState title={t('emptyTitle')} body={t('emptyBody')} />
        ) : (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
            {banks.map((b) => (
              <li key={b.id} style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 12, padding: '0.8rem 1rem', display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
                <div style={{ flex: 1, minWidth: 200 }}>
                  <Link href={`/instructor/question-banks/${b.id}`} style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{b.title}</Link>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    {b.course_id ? courseTitle(b.course_id) ?? t('courseBank') : t('everyone')}
                    {' · '}{t(`status.${b.status}`)}{' · '}{t(`purposeShort.${b.purpose}`)}
                  </div>
                </div>
                <span style={{ fontSize: '0.85rem' }}>{t('questionCount', { count: b._count.questions })}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </PageTemplate>
  );
}
