'use client';

// Jobs matched to my mastered skills (phase F, docs/CREDENTIALS.md).

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Briefcase } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';

interface Job {
  id: string;
  title: string;
  description: string;
  location: string | null;
  employment_type: string;
  closes_on: string | null;
  employer: string | null;
  skills: { id: string; name: string | null; name_am: string | null; mastered: boolean }[];
  match: number;
  application: string | null;
}

const TYPES = ['full_time', 'part_time', 'internship', 'apprenticeship', 'contract'];

export default function JobsPage() {
  const t = useTranslations('jobs');
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [consent, setConsent] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!authLoading && !user) router.push('/login?redirect=%2Fjobs');
  }, [authLoading, user, router]);

  const load = () => authFetch('/api/jobs').then((r) => (r.ok ? r.json() : Promise.reject(r))).then(setJobs).catch(() => setFailed(true));
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads this page's data from the API
  useEffect(() => { if (user) void load(); }, [user]);

  const apply = async (e: React.FormEvent, job: Job) => {
    e.preventDefault();
    const res = await authFetch(`/api/jobs/${job.id}/apply`, { method: 'POST', body: JSON.stringify({ message, consent }) });
    const j = await res.json().catch(() => ({}));
    if (res.ok) { setNotice(t('applied')); setOpen(null); setMessage(''); setConsent(false); void load(); }
    else setNotice(res.status === 403 ? t('adultsOnly') : typeof j?.message === 'string' ? j.message : t('failed'));
  };

  const withdraw = async (job: Job) => {
    if (!window.confirm(t('withdrawConfirm'))) return;
    const res = await authFetch(`/api/jobs/${job.id}/withdraw`, { method: 'POST' });
    if (res.ok) { setNotice(t('withdrawn')); void load(); }
  };

  if (authLoading || (!jobs && !failed)) return <PageTemplate><LoadingState /></PageTemplate>;
  if (failed || !jobs) return <PageTemplate><ErrorState /></PageTemplate>;

  return (
    <PageTemplate>
      <div style={{ maxWidth: 860, margin: '0 auto', padding: '2rem 1rem' }}>
        <h1 style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '1.7rem', margin: '0 0 0.5rem' }}>
          <Briefcase aria-hidden="true" size={26} /> {t('title')}
        </h1>
        <p style={{ color: 'var(--text-secondary)', margin: '0 0 1.25rem' }}>{t('intro')}</p>
        {notice && <p role="status" style={{ fontWeight: 600 }}>{notice}</p>}
        {jobs.length === 0 && <p style={{ color: 'var(--text-secondary)' }}>{t('none')}</p>}
        <ul style={{ listStyle: 'none', padding: 0, display: 'grid', gap: '0.9rem' }}>
          {jobs.map((j) => (
            <li key={j.id} style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1rem 1.25rem' }}>
              <h2 style={{ margin: '0 0 0.25rem', fontSize: '1.1rem' }}>{j.title}</h2>
              <p style={{ margin: '0 0 0.5rem', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                {[j.employer, j.location, t(`types.${TYPES.includes(j.employment_type) ? j.employment_type : 'contract'}`), j.closes_on ? t('closes', { date: format.dateTime(new Date(j.closes_on), { dateStyle: 'medium', timeZone: 'UTC' }) }) : null].filter(Boolean).join(' · ')}
              </p>
              {j.skills.length > 0 && (
                <p style={{ margin: '0 0 0.5rem', fontSize: '0.9rem' }}>
                  <strong>{t('match', { percent: j.match })}</strong>{' '}
                  {j.skills.map((s) => `${s.mastered ? '✓ ' : ''}${(locale === 'am' && s.name_am) || s.name}`).join(', ')}
                </p>
              )}
              <p style={{ margin: '0 0 0.5rem', whiteSpace: 'pre-wrap' }}>{j.description}</p>
              {j.application && j.application !== 'withdrawn' ? (
                <p style={{ margin: 0 }}>
                  {t(`status.${['submitted', 'seen', 'shortlisted', 'declined'].includes(j.application) ? j.application : 'submitted'}`)}{' '}
                  <button type="button" className="btn-ghost" onClick={() => withdraw(j)}>{t('withdraw')}</button>
                </p>
              ) : open === j.id ? (
                <form onSubmit={(e) => apply(e, j)} style={{ display: 'grid', gap: 8 }}>
                  <label style={{ display: 'grid', gap: 4 }}>{t('message')}
                    <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3} maxLength={2000}
                      style={{ padding: '0.55rem', borderRadius: 8, border: '1px solid var(--card-border)', background: 'var(--bg-surface)', color: 'var(--text-primary)', font: 'inherit' }} />
                  </label>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                    <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                    <span>{t('consent', { employer: j.employer ?? '' })}</span>
                  </label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="submit" className="btn-primary" disabled={!consent}>{t('send')}</button>
                    <button type="button" className="btn-ghost" onClick={() => setOpen(null)}>{t('cancel')}</button>
                  </div>
                </form>
              ) : (
                <button type="button" className="btn-primary" onClick={() => { setOpen(j.id); setConsent(false); }}>{t('apply')}</button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </PageTemplate>
  );
}
