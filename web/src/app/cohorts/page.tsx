'use client';

// My cohorts, and joining one with the code from a teacher (phase E, docs/COHORTS.md).

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Users } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';

interface Mine { id: string; name: string; starts_on: string; ends_on: string; status: string; role: string }

export default function CohortsPage() {
  const t = useTranslations('cohorts');
  const format = useFormatter();
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const [mine, setMine] = useState<Mine[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) router.push('/login?redirect=%2Fcohorts');
  }, [authLoading, user, router]);

  useEffect(() => {
    if (!user) return;
    authFetch('/api/cohorts/mine').then((r) => (r.ok ? r.json() : Promise.reject(r))).then(setMine).catch(() => setFailed(true));
  }, [user]);

  const join = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice('');
    try {
      const res = await authFetch('/api/cohorts/join', { method: 'POST', body: JSON.stringify({ join_code: code.trim() }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice(res.status === 404 ? t('codeNotFound') : res.status === 403 ? t('enrolFirst') : res.status === 409 ? t('notJoinable') : t('failed'));
        return;
      }
      router.push(`/cohorts/${body.cohort_id}`);
    } finally {
      setBusy(false);
    }
  };

  if (authLoading || (!mine && !failed)) return <PageTemplate><LoadingState /></PageTemplate>;
  if (failed || !mine) return <PageTemplate><ErrorState /></PageTemplate>;

  return (
    <PageTemplate>
      <div style={{ maxWidth: 820, margin: '0 auto', padding: '2rem 1rem' }}>
        <h1 style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '1.7rem', margin: '0 0 0.5rem' }}>
          <Users aria-hidden="true" size={26} /> {t('title')}
        </h1>
        <p style={{ color: 'var(--text-secondary)', margin: '0 0 1.25rem' }}>{t('intro')}</p>
        <form onSubmit={join} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: '1.5rem' }}>
          <label style={{ display: 'grid', gap: 6 }}>
            {t('codeLabel')}
            <input value={code} onChange={(e) => setCode(e.target.value)} maxLength={16} autoComplete="off"
              style={{ padding: '0.55rem 0.7rem', borderRadius: 8, border: '1px solid var(--card-border)', background: 'var(--bg-surface)', color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.1em' }} />
          </label>
          <button type="submit" className="btn-primary" disabled={busy || code.trim().length < 4}>{t('join')}</button>
        </form>
        {notice && <p role="status" style={{ color: 'var(--warning)' }}>{notice}</p>}
        {mine.length === 0 ? (
          <p style={{ color: 'var(--text-secondary)' }}>{t('none')}</p>
        ) : (
          <ul style={{ listStyle: 'none', padding: 0, display: 'grid', gap: '0.75rem' }}>
            {mine.map((c) => (
              <li key={c.id} style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 14, padding: '1rem 1.25rem' }}>
                <Link href={`/cohorts/${c.id}`} style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{c.name}</Link>
                <p style={{ margin: '0.25rem 0 0', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                  {t('dates', { from: format.dateTime(new Date(c.starts_on), { dateStyle: 'medium', timeZone: 'UTC' }), to: format.dateTime(new Date(c.ends_on), { dateStyle: 'medium', timeZone: 'UTC' }) })}
                  {c.role === 'mentor' ? ` · ${t('mentor')}` : ''}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </PageTemplate>
  );
}
