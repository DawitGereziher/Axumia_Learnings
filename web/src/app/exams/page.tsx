'use client';

// Grade 12 mock exams (phase C, docs/EXAMS.md).

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ClipboardCheck } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';

interface Exam {
  id: string;
  slug: string;
  title: string;
  title_am: string | null;
  stream: string;
  duration_min: number;
  question_count: number;
  available_questions: number;
  attempts: number;
  best_percent: number | null;
  last_percent: number | null;
  open_attempt: string | null;
}

export default function ExamsPage() {
  const t = useTranslations('exams');
  const locale = useLocale();
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const [exams, setExams] = useState<Exam[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) router.push('/login?redirect=%2Fexams');
  }, [authLoading, user, router]);

  useEffect(() => {
    if (!user) return;
    authFetch('/api/exams')
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then(setExams)
      .catch(() => setFailed(true));
  }, [user]);

  if (authLoading || (!exams && !failed)) return <PageTemplate><LoadingState /></PageTemplate>;
  if (failed || !exams) return <PageTemplate><ErrorState /></PageTemplate>;

  return (
    <PageTemplate>
      <div style={{ maxWidth: 900, margin: '0 auto', padding: '2rem 1rem' }}>
        <h1 style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '1.7rem', margin: '0 0 0.5rem' }}>
          <ClipboardCheck aria-hidden="true" size={26} /> {t('title')}
        </h1>
        <p style={{ color: 'var(--text-secondary)', margin: '0 0 1.5rem' }}>{t('intro')}</p>
        {exams.length === 0 && <p style={{ color: 'var(--text-secondary)' }}>{t('none')}</p>}
        <ul style={{ listStyle: 'none', padding: 0, display: 'grid', gap: '0.75rem' }}>
          {exams.map((e) => (
            <li key={e.id} style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1rem 1.25rem' }}>
              <h2 style={{ margin: '0 0 0.25rem', fontSize: '1.05rem' }}>
                <Link href={`/exams/${e.slug}`} style={{ color: 'var(--text-primary)' }}>
                  {(locale === 'am' && e.title_am) || e.title}
                </Link>
              </h2>
              <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                {t('shape', { questions: e.question_count, minutes: e.duration_min })}
                {' · '}
                {e.attempts > 0
                  ? t('results', { count: e.attempts, best: Math.round(e.best_percent ?? 0), last: Math.round(e.last_percent ?? 0) })
                  : t('notTaken')}
              </p>
              {e.available_questions < Math.min(10, e.question_count) && (
                <p style={{ margin: '0.25rem 0 0', color: 'var(--warning)', fontSize: '0.85rem' }}>{t('comingSoon')}</p>
              )}
              {e.open_attempt && (
                <p style={{ margin: '0.5rem 0 0' }}>
                  <Link href={`/exams/attempts/${e.open_attempt}`} style={{ fontWeight: 700 }}>{t('resume')}</Link>
                </p>
              )}
            </li>
          ))}
        </ul>
      </div>
    </PageTemplate>
  );
}
