'use client';

// What to do next: due reviews, the hardest skills and suggested courses (phase H).

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Sparkles } from 'lucide-react';
import { authFetch } from '@/lib/auth';

interface Recs {
  review_due: number;
  weak_skills: { id: string; name: string | null; p_known: number }[];
  courses: { id: string; title: string; slug: string; reason: 'also_taken' | 'popular' }[];
}

const card: React.CSSProperties = { background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.1rem 1.25rem', marginBottom: '1.5rem' };

export default function RecommendedCard() {
  const t = useTranslations('recommendations');
  const [recs, setRecs] = useState<Recs | null>(null);

  useEffect(() => {
    authFetch('/api/recommendations/me')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: Recs | null) => setRecs(d))
      .catch(() => setRecs(null));
  }, []);

  if (!recs || (!recs.review_due && !recs.weak_skills.length && !recs.courses.length)) return null;

  return (
    <section style={card} aria-labelledby="recs-title">
      <h2 id="recs-title" style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '0 0 0.75rem', fontSize: '1.1rem' }}>
        <Sparkles aria-hidden size={18} /> {t('title')}
      </h2>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '0.5rem' }}>
        {recs.review_due > 0 && (
          <li><Link href="/practice" style={{ fontWeight: 700 }}>{t('reviewDue', { count: recs.review_due })}</Link></li>
        )}
        {recs.weak_skills.length > 0 && (
          <li>
            {t('practise')}{' '}
            {recs.weak_skills.map((s, i) => (
              <React.Fragment key={s.id}>
                {i > 0 && ', '}
                <Link href="/my-skills">{s.name ?? t('aSkill')}</Link>
              </React.Fragment>
            ))}
          </li>
        )}
        {recs.courses.map((c) => (
          <li key={c.id}>
            <Link href={`/courses/${c.slug}`} style={{ fontWeight: 600 }}>{c.title}</Link>
            <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}> · {c.reason === 'also_taken' ? t('alsoTaken') : t('popular')}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
