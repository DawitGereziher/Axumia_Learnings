'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { CheckCircle2, Circle, Clock, XCircle } from 'lucide-react';
import { authFetch } from '@/lib/auth';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

interface Step {
  id: 'profile' | 'photo' | 'identity' | 'teach' | 'payout';
  done: boolean;
  optional?: boolean;
  status?: string;
  reason?: string | null;
  href: string;
}

interface Onboarding {
  steps: Step[];
  done: number;
  total: number;
  complete: boolean;
}

/**
 * Steps from sign-up to teaching, with the identity check's status in plain words and the
 * reviewer's reason when it needs changes (checklist part 13). Hidden once everything is done,
 * unless `always` is set.
 */
export default function OnboardingChecklist({ always = false }: { always?: boolean }) {
  const t = useTranslations('instructorOnboarding');
  const [data, setData] = useState<Onboarding | null>(null);

  useEffect(() => {
    authFetch(`${API}/api/users/me/instructor-onboarding`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: Onboarding | null) => setData(d))
      .catch(() => setData(null));
  }, []);

  if (!data || (data.complete && !always)) return null;

  const icon = (s: Step) => {
    if (s.done) return <CheckCircle2 size={20} color="var(--success)" aria-hidden="true" />;
    if (s.id === 'identity' && s.status === 'submitted') return <Clock size={20} color="var(--warning)" aria-hidden="true" />;
    if (s.id === 'identity' && s.status === 'rejected') return <XCircle size={20} color="var(--error)" aria-hidden="true" />;
    return <Circle size={20} color="var(--text-muted)" aria-hidden="true" />;
  };

  const description = (s: Step) =>
    s.id === 'identity' ? t(`identity.${s.status ?? 'pending'}`) : t(`${s.id}.${s.done ? 'done' : 'todo'}`);

  return (
    <section
      aria-labelledby="onboarding-title"
      style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.25rem 1.5rem', marginBottom: '1.5rem' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '1rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
        <h2 id="onboarding-title" style={{ fontSize: '1.1rem', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
          {data.complete ? t('titleDone') : t('title')}
        </h2>
        <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>{t('progress', { done: data.done, total: data.total })}</span>
      </div>
      <div role="progressbar" aria-label={t('title')} aria-valuemin={0} aria-valuemax={data.total} aria-valuenow={data.done}
        style={{ height: 6, background: 'var(--overlay-2)', borderRadius: 99, overflow: 'hidden', marginBottom: '1rem' }}>
        <div style={{ width: `${(data.done / data.total) * 100}%`, height: '100%', background: 'var(--success)', transition: 'width 0.4s' }} />
      </div>
      <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
        {data.steps.map((s) => (
          <li key={s.id} style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
            <span style={{ flexShrink: 0, marginTop: 2 }}>{icon(s)}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '0.92rem' }}>
                {t(`${s.id}.title`)}
                {s.optional && <span style={{ fontWeight: 400, color: 'var(--text-muted)', fontSize: '0.8rem' }}> · {t('optional')}</span>}
                <span className="sr-only"> · {s.done ? t('stepDone') : t('stepToDo')}</span>
              </div>
              <div style={{ color: 'var(--text-secondary)', fontSize: '0.84rem', lineHeight: 1.45 }}>{description(s)}</div>
              {s.id === 'identity' && s.status === 'rejected' && s.reason && (
                <p role="note" style={{ margin: '0.4rem 0 0', padding: '0.5rem 0.75rem', borderRadius: 8, background: 'rgba(239,68,68,0.08)', color: 'var(--error)', fontSize: '0.84rem' }}>
                  {t('identity.reason', { reason: s.reason })}
                </p>
              )}
            </div>
            {!s.done && !(s.id === 'identity' && s.status === 'submitted') && (
              <Link href={s.href} className="btn-ghost" style={{ padding: '0.35rem 0.85rem', borderRadius: 999, fontSize: '0.8rem', whiteSpace: 'nowrap' }}>
                {s.id === 'identity' && s.status === 'rejected' ? t('fixAndResend') : t(`${s.id}.action`)}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
