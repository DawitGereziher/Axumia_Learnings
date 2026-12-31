'use client';

// A learner's public skills profile (phase F). Only shown when they turned it on.

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Award, BadgeCheck } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { LoadingState } from '@/components/ui/States';
import { API } from '@/lib/auth';

interface Profile {
  handle: string;
  name: string | null;
  headline: string | null;
  badges: { number: string; kind: string; title: string; score_percent: number | null; supervised_by: string | null; issued_at: string }[];
  certificates: { number: string; title: string | null; issued_at: string }[];
  mastered_by_subject: Record<string, number>;
}

export default function PublicProfilePage() {
  const t = useTranslations('badges');
  const format = useFormatter();
  const { handle } = useParams<{ handle: string }>();
  const [p, setP] = useState<Profile | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    fetch(`${API}/api/credentials/profiles/${encodeURIComponent(handle)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then(setP)
      .catch(() => setMissing(true));
  }, [handle]);

  if (!p && !missing) return <PageTemplate><LoadingState /></PageTemplate>;
  if (missing || !p) return <PageTemplate><p style={{ maxWidth: 640, margin: '3rem auto', padding: '0 1rem' }}>{t('profileNotFound')}</p></PageTemplate>;

  const date = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium' });
  const subjects = Object.entries(p.mastered_by_subject);
  return (
    <PageTemplate>
      <div style={{ maxWidth: 760, margin: '0 auto', padding: '2rem 1rem' }}>
        <h1 style={{ fontSize: '1.8rem', margin: '0 0 0.25rem' }}>{p.name ?? p.handle}</h1>
        {p.headline && <p style={{ color: 'var(--text-secondary)', margin: '0 0 1.25rem' }}>{p.headline}</p>}
        {subjects.length > 0 && (
          <p style={{ margin: '0 0 1.25rem' }}>
            {t('masteredLine', { count: subjects.reduce((n, [, c]) => n + c, 0) })}{' '}
            <span style={{ color: 'var(--text-secondary)' }}>{subjects.map(([s, c]) => `${s} (${c})`).join(', ')}</span>
          </p>
        )}
        <h2 style={{ fontSize: '1.15rem', margin: '0 0 0.5rem' }}>{t('badgesTitle')}</h2>
        {p.badges.length === 0 ? <p style={{ color: 'var(--text-secondary)' }}>{t('noBadges')}</p> : (
          <ul style={{ listStyle: 'none', padding: 0, display: 'grid', gap: 8, margin: '0 0 1.25rem' }}>
            {p.badges.map((b) => (
              <li key={b.number} style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                <BadgeCheck aria-hidden="true" size={18} />
                <span>
                  <Link href={`/verify/badge/${b.number}`} style={{ fontWeight: 700 }}>{b.title}</Link>
                  <span style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                    {' '}· {date(b.issued_at)}{b.score_percent !== null ? ` · ${b.score_percent}%` : ''}{b.supervised_by ? ` · ${t('supervisedBy', { org: b.supervised_by })}` : ''}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
        <h2 style={{ fontSize: '1.15rem', margin: '0 0 0.5rem' }}>{t('certificatesTitle')}</h2>
        {p.certificates.length === 0 ? <p style={{ color: 'var(--text-secondary)' }}>{t('noCertificates')}</p> : (
          <ul style={{ listStyle: 'none', padding: 0, display: 'grid', gap: 8 }}>
            {p.certificates.map((c) => (
              <li key={c.number} style={{ display: 'flex', gap: 8 }}>
                <Award aria-hidden="true" size={18} />
                <span><Link href={`/verify/certificate/${c.number}`} style={{ fontWeight: 700 }}>{c.title}</Link> <span style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>· {date(c.issued_at)}</span></span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </PageTemplate>
  );
}
