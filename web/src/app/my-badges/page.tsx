'use client';

// My badges and skills profile (phase F, docs/CREDENTIALS.md): claim signed badges for mastered
// skills and passed mock exams, and choose whether to show them on a public profile.

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BadgeCheck } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';

interface Badge { id: string; number: string; kind: string; title: string; score_percent: number | null; supervised_by: string | null; issued_at: string; revoked_at: string | null; verify_url: string }
interface Available {
  skills: { skill_id: string; name: string; name_am: string | null }[];
  exams: { blueprint_id: string; title: string; title_am: string | null; percent: number; supervised: boolean; upgrade: boolean }[];
}
interface Profile { handle: string | null; is_public: boolean; headline: string | null; show_exam_scores: boolean; can_be_public: boolean; url: string | null }

const card: React.CSSProperties = {
  background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.25rem', marginBottom: '1rem',
};
const field: React.CSSProperties = {
  padding: '0.5rem 0.65rem', borderRadius: 8, border: '1px solid var(--card-border)', background: 'var(--bg-surface)', color: 'var(--text-primary)', font: 'inherit',
};

export default function MyBadgesPage() {
  const t = useTranslations('badges');
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const [badges, setBadges] = useState<Badge[] | null>(null);
  const [avail, setAvail] = useState<Available | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState({ handle: '', headline: '', is_public: false, show_exam_scores: true });

  useEffect(() => {
    if (!authLoading && !user) router.push('/login?redirect=%2Fmy-badges');
  }, [authLoading, user, router]);

  const load = useCallback(() => {
    Promise.all([
      authFetch('/api/credentials/badges').then((r) => (r.ok ? r.json() : Promise.reject(r))),
      authFetch('/api/credentials/badges/available').then((r) => (r.ok ? r.json() : Promise.reject(r))),
      authFetch('/api/credentials/profile').then((r) => (r.ok ? r.json() : Promise.reject(r))),
    ]).then(([b, a, p]: [Badge[], Available, Profile]) => {
      setBadges(b);
      setAvail(a);
      setProfile(p);
      setForm({ handle: p.handle ?? '', headline: p.headline ?? '', is_public: p.is_public, show_exam_scores: p.show_exam_scores });
    }).catch(() => setFailed(true));
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads this page's data from the API
  useEffect(() => { if (user) load(); }, [user, load]);

  const claim = async (key: string, body: Record<string, string>) => {
    setBusy(key);
    setNotice('');
    const res = await authFetch('/api/credentials/badges', { method: 'POST', body: JSON.stringify(body) });
    setBusy(null);
    if (res.ok) { setNotice(t('claimed')); load(); } else setNotice(t('failed'));
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('profile');
    const res = await authFetch('/api/credentials/profile', {
      method: 'PUT',
      body: JSON.stringify({ handle: form.handle.trim().toLowerCase(), headline: form.headline.trim() || null, is_public: form.is_public, show_exam_scores: form.show_exam_scores }),
    });
    const j = await res.json().catch(() => ({}));
    setBusy(null);
    if (res.ok) { setProfile(j); setNotice(t('profileSaved')); } else setNotice(typeof j?.message === 'string' ? j.message : t('failed'));
  };

  if (authLoading || (!badges && !failed)) return <PageTemplate><LoadingState /></PageTemplate>;
  if (failed || !badges || !avail || !profile) return <PageTemplate><ErrorState /></PageTemplate>;

  return (
    <PageTemplate>
      <div style={{ maxWidth: 820, margin: '0 auto', padding: '2rem 1rem' }}>
        <h1 style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '1.7rem', margin: '0 0 0.5rem' }}>
          <BadgeCheck aria-hidden="true" size={26} /> {t('title')}
        </h1>
        <p style={{ color: 'var(--text-secondary)', margin: '0 0 1.25rem' }}>{t('intro')}</p>
        {notice && <p role="status" style={{ fontWeight: 600 }}>{notice}</p>}

        {(avail.skills.length > 0 || avail.exams.length > 0) && (
          <section style={card} aria-labelledby="b-ready">
            <h2 id="b-ready" style={{ margin: '0 0 0.5rem', fontSize: '1.1rem' }}>{t('readyTitle')}</h2>
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}>
              {avail.skills.map((s) => (
                <li key={s.skill_id} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ flex: 1 }}>{t('skillBadge', { name: (locale === 'am' && s.name_am) || s.name })}</span>
                  <button type="button" className="btn-primary" disabled={busy !== null} onClick={() => claim(s.skill_id, { skill_id: s.skill_id })}>{t('claim')}</button>
                </li>
              ))}
              {avail.exams.map((e) => (
                <li key={e.blueprint_id} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ flex: 1 }}>
                    {t('examBadge', { title: (locale === 'am' && e.title_am) || e.title, percent: Math.round(e.percent) })}
                    {e.supervised ? ` · ${t('supervised')}` : ''}
                  </span>
                  <button type="button" className="btn-primary" disabled={busy !== null} onClick={() => claim(e.blueprint_id, { blueprint_id: e.blueprint_id })}>{e.upgrade ? t('update') : t('claim')}</button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section style={card} aria-labelledby="b-mine">
          <h2 id="b-mine" style={{ margin: '0 0 0.5rem', fontSize: '1.1rem' }}>{t('badgesTitle')}</h2>
          {badges.length === 0 ? <p style={{ margin: 0, color: 'var(--text-secondary)' }}>{t('noneYet')}</p> : (
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}>
              {badges.map((b) => (
                <li key={b.id}>
                  <Link href={`/verify/badge/${b.number}`} style={{ fontWeight: 700 }}>{b.title}</Link>
                  <span style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                    {' '}· {format.dateTime(new Date(b.issued_at), { dateStyle: 'medium' })}
                    {b.score_percent !== null ? ` · ${b.score_percent}%` : ''}
                    {b.supervised_by ? ` · ${t('supervisedBy', { org: b.supervised_by })}` : ''}
                    {b.revoked_at ? ` · ${t('revoked')}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p style={{ margin: '0.75rem 0 0', fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('openBadgesNote')}</p>
        </section>

        <form onSubmit={save} style={card} aria-labelledby="b-profile">
          <h2 id="b-profile" style={{ margin: '0 0 0.5rem', fontSize: '1.1rem' }}>{t('profileTitle')}</h2>
          <p style={{ margin: '0 0 0.75rem', color: 'var(--text-secondary)' }}>{t('profileIntro')}</p>
          <div style={{ display: 'grid', gap: 10 }}>
            <label style={{ display: 'grid', gap: 4 }}>{t('handle')}
              <input value={form.handle} onChange={(e) => setForm({ ...form, handle: e.target.value })} minLength={3} maxLength={40} pattern="[a-z0-9][a-z0-9-]{2,39}" required style={field} />
            </label>
            <label style={{ display: 'grid', gap: 4 }}>{t('headline')}
              <input value={form.headline} onChange={(e) => setForm({ ...form, headline: e.target.value })} maxLength={160} style={field} />
            </label>
            {profile.can_be_public ? (
              <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input type="checkbox" checked={form.is_public} onChange={(e) => setForm({ ...form, is_public: e.target.checked })} />
                {t('makePublic')}
              </label>
            ) : (
              <p style={{ margin: 0, color: 'var(--text-secondary)' }}>{t('minorPrivate')}</p>
            )}
            <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="checkbox" checked={form.show_exam_scores} onChange={(e) => setForm({ ...form, show_exam_scores: e.target.checked })} />
              {t('showExams')}
            </label>
            <div><button type="submit" className="btn-primary" disabled={busy !== null}>{t('save')}</button></div>
            {profile.is_public && profile.handle && (
              <p style={{ margin: 0 }}>{t('publicAt')} <Link href={`/p/${profile.handle}`}>{`/p/${profile.handle}`}</Link></p>
            )}
          </div>
        </form>
        <p><Link href="/jobs" style={{ fontWeight: 700 }}>{t('jobsLink')}</Link></p>
      </div>
    </PageTemplate>
  );
}
