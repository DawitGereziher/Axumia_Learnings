'use client';

// An organisation's jobs and supervised mock exam windows (phase F), for its owners and admins.

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';

interface Job { id: string; title: string; status: string; employment_type: string; created_at: string; _count: { applications: number } }
interface Application { id: string; status: string; message: string | null; created_at: string; shared: { name: string | null; email: string; badges: { number: string; title: string; score_percent: number | null; supervised_by: string | null }[]; certificates: { number: string; title: string | null }[] } }
interface Supervision { id: string; code: string; blueprint_id: string; opens_at: string; closes_at: string; sittings: number }
interface Exam { id: string; title: string }
interface Skill { id: string; name: string; parent_id: string | null }

const card: React.CSSProperties = { background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.25rem', marginBottom: '1rem' };
const field: React.CSSProperties = { padding: '0.5rem 0.65rem', borderRadius: 8, border: '1px solid var(--card-border)', background: 'var(--bg-surface)', color: 'var(--text-primary)', font: 'inherit' };
const TYPES = ['full_time', 'part_time', 'internship', 'apprenticeship', 'contract'];

export default function OrgJobsPage() {
  const t = useTranslations('jobs');
  const format = useFormatter();
  const router = useRouter();
  const { id: orgId } = useParams<{ id: string }>();
  const { user, isLoading: authLoading } = useAuth();
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [sups, setSups] = useState<Supervision[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [skillQ, setSkillQ] = useState('');
  const [apps, setApps] = useState<{ job: string; list: Application[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState('');
  const [f, setF] = useState<Record<string, string>>({ type: 'full_time' });
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  useEffect(() => {
    if (!authLoading && !user) router.push(`/login?redirect=${encodeURIComponent(`/organisations/${orgId}/jobs`)}`);
  }, [authLoading, user, router, orgId]);

  const load = useCallback(() => {
    Promise.all([
      authFetch(`/api/jobs/org/${orgId}`).then((r) => (r.ok ? r.json() : Promise.reject(r))),
      authFetch(`/api/jobs/org/${orgId}/supervisions`).then((r) => (r.ok ? r.json() : [])),
      authFetch('/api/exams').then((r) => (r.ok ? r.json() : [])),
      authFetch('/api/skills').then((r) => (r.ok ? r.json() : { skills: [] })),
    ]).then(([j, s, e, k]) => { setJobs(j); setSups(s); setExams(e); setSkills(k.skills ?? []); }).catch(() => setFailed(true));
  }, [orgId]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads this page's data from the API
  useEffect(() => { if (user) load(); }, [user, load]);

  const post = async (path: string, body: unknown, ok: string, method = 'POST') => {
    setNotice('');
    const res = await authFetch(path, { method, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { setNotice(typeof j?.message === 'string' ? j.message : Array.isArray(j?.message) ? j.message.join(', ') : t('failed')); return null; }
    setNotice(ok);
    load();
    return j;
  };

  const openApps = async (jobId: string) => {
    const res = await authFetch(`/api/jobs/${jobId}/applications`);
    if (res.ok) setApps({ job: jobId, list: await res.json() });
  };

  if (authLoading || (!jobs && !failed)) return <PageTemplate><LoadingState /></PageTemplate>;
  if (failed || !jobs) return <PageTemplate><ErrorState /></PageTemplate>;
  const when = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <PageTemplate>
      <div style={{ maxWidth: 960, margin: '0 auto', padding: '2rem 1rem' }}>
        <Link href={`/organisations/${orgId}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)', textDecoration: 'none', marginBottom: '1rem' }}>
          <ArrowLeft aria-hidden="true" size={16} /> {t('backToOrg')}
        </Link>
        <h1 style={{ fontSize: '1.6rem', margin: '0 0 1rem' }}>{t('orgTitle')}</h1>
        {notice && <p role="status" style={{ fontWeight: 600 }}>{notice}</p>}

        <section style={card} aria-labelledby="o-sup">
          <h2 id="o-sup" style={{ margin: '0 0 0.5rem', fontSize: '1.1rem' }}>{t('supTitle')}</h2>
          <p style={{ margin: '0 0 0.75rem', color: 'var(--text-secondary)' }}>{t('supIntro')}</p>
          <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', alignItems: 'end' }}>
            <label style={{ display: 'grid', gap: 4 }}>{t('exam')}
              <select value={f.bp ?? ''} onChange={set('bp')} style={field}>
                <option value="">{t('pickExam')}</option>
                {exams.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
              </select>
            </label>
            <label style={{ display: 'grid', gap: 4 }}>{t('opens')}<input type="datetime-local" value={f.so ?? ''} onChange={set('so')} style={field} /></label>
            <label style={{ display: 'grid', gap: 4 }}>{t('closesAt')}<input type="datetime-local" value={f.sc ?? ''} onChange={set('sc')} style={field} /></label>
            <div><button type="button" className="btn-primary" disabled={!f.bp || !f.so || !f.sc}
              onClick={() => post(`/api/jobs/org/${orgId}/supervisions`, { blueprint_id: f.bp, opens_at: new Date(f.so).toISOString(), closes_at: new Date(f.sc).toISOString() }, t('supCreated'))}>{t('supCreate')}</button></div>
          </div>
          {sups.length > 0 && (
            <ul style={{ margin: '1rem 0 0', paddingInlineStart: '1.1rem', display: 'grid', gap: 4 }}>
              {sups.map((s) => (
                <li key={s.id}>
                  <strong style={{ fontFamily: 'monospace' }}>{s.code}</strong> · {exams.find((e) => e.id === s.blueprint_id)?.title ?? ''} · {when(s.opens_at)} – {when(s.closes_at)} · {t('sittings', { count: s.sittings })}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section style={card} aria-labelledby="o-new">
          <h2 id="o-new" style={{ margin: '0 0 0.75rem', fontSize: '1.1rem' }}>{t('newJob')}</h2>
          <div style={{ display: 'grid', gap: 8 }}>
            <label style={{ display: 'grid', gap: 4 }}>{t('jobTitle')}<input value={f.title ?? ''} onChange={set('title')} maxLength={160} style={field} /></label>
            <label style={{ display: 'grid', gap: 4 }}>{t('description')}<textarea rows={4} value={f.desc ?? ''} onChange={set('desc')} maxLength={6000} style={field} /></label>
            <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
              <label style={{ display: 'grid', gap: 4 }}>{t('location')}<input value={f.loc ?? ''} onChange={set('loc')} maxLength={120} style={field} /></label>
              <label style={{ display: 'grid', gap: 4 }}>{t('type')}
                <select value={f.type} onChange={set('type')} style={field}>{TYPES.map((x) => <option key={x} value={x}>{t(`types.${x}`)}</option>)}</select>
              </label>
              <label style={{ display: 'grid', gap: 4 }}>{t('closesOn')}<input type="date" value={f.closes ?? ''} onChange={set('closes')} style={field} /></label>
            </div>
            <fieldset style={{ border: '1px solid var(--card-border)', borderRadius: 10, padding: '0.75rem' }}>
              <legend style={{ padding: '0 0.3rem' }}>{t('skills')}</legend>
              <p style={{ margin: '0 0 0.5rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('skillsHint')}</p>
              <label style={{ display: 'grid', gap: 4, marginBottom: 6 }}>{t('findSkill')}
                <input value={skillQ} onChange={(e) => setSkillQ(e.target.value)} style={field} />
              </label>
              <div style={{ display: 'grid', gap: 4, maxHeight: 180, overflowY: 'auto' }}>
                {skills
                  .filter((k) => picked.includes(k.id) || (skillQ.trim().length > 1 && k.name.toLowerCase().includes(skillQ.trim().toLowerCase())))
                  .slice(0, 40)
                  .map((k) => (
                    <label key={k.id} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <input type="checkbox" checked={picked.includes(k.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, k.id] : p.filter((x) => x !== k.id)))} />
                      {k.name}
                    </label>
                  ))}
              </div>
            </fieldset>
            <div><button type="button" className="btn-primary" disabled={!f.title || (f.desc ?? '').length < 20}
              onClick={() => post(`/api/jobs/org/${orgId}`, { title: f.title, description: f.desc, location: f.loc || null, employment_type: f.type, closes_on: f.closes || null, skill_ids: picked }, t('jobCreated')).then((r) => { if (r) setPicked([]); })}>{t('postJob')}</button></div>
          </div>
        </section>

        <section style={card} aria-labelledby="o-jobs">
          <h2 id="o-jobs" style={{ margin: '0 0 0.75rem', fontSize: '1.1rem' }}>{t('yourJobs')}</h2>
          {jobs.length === 0 ? <p style={{ margin: 0, color: 'var(--text-secondary)' }}>{t('noJobs')}</p> : (
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}>
              {jobs.map((j) => (
                <li key={j.id} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ flex: 1 }}><strong>{j.title}</strong> · {t(`jobStatus.${j.status === 'closed' ? 'closed' : 'open'}`)} · {t('applicationsCount', { count: j._count.applications })}</span>
                  <button type="button" className="btn-ghost" onClick={() => openApps(j.id)}>{t('seeApplications')}</button>
                  <button type="button" className="btn-ghost" onClick={() => post(`/api/jobs/${j.id}`, { status: j.status === 'open' ? 'closed' : 'open' }, t('saved'), 'PATCH')}>
                    {j.status === 'open' ? t('close') : t('reopen')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {apps && (
          <section style={card} aria-labelledby="o-apps">
            <h2 id="o-apps" style={{ margin: '0 0 0.75rem', fontSize: '1.1rem' }}>{t('applicationsTitle')}</h2>
            {apps.list.length === 0 ? <p style={{ margin: 0, color: 'var(--text-secondary)' }}>{t('noApplications')}</p> : (
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.9rem' }}>
                {apps.list.map((a) => (
                  <li key={a.id}>
                    <p style={{ margin: 0 }}><strong>{a.shared.name ?? a.shared.email}</strong> · {a.shared.email} · {t(`status.${['seen', 'shortlisted', 'declined'].includes(a.status) ? a.status : 'submitted'}`)}</p>
                    {a.message && <p style={{ margin: '0.25rem 0', whiteSpace: 'pre-wrap' }}>{a.message}</p>}
                    <p style={{ margin: '0.25rem 0', fontSize: '0.9rem' }}>
                      {a.shared.badges.map((b) => <span key={b.number}><Link href={`/verify/badge/${b.number}`}>{b.title}</Link>{b.score_percent !== null ? ` (${b.score_percent}%)` : ''}; </span>)}
                      {a.shared.certificates.map((c) => <span key={c.number}><Link href={`/verify/certificate/${c.number}`}>{c.title}</Link>; </span>)}
                    </p>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button type="button" className="btn-ghost" onClick={async () => { await post(`/api/jobs/applications/${a.id}`, { status: 'shortlisted' }, t('saved'), 'PATCH'); void openApps(apps.job); }}>{t('shortlist')}</button>
                      <button type="button" className="btn-ghost" onClick={async () => { await post(`/api/jobs/applications/${a.id}`, { status: 'declined' }, t('saved'), 'PATCH'); void openApps(apps.job); }}>{t('decline')}</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </PageTemplate>
  );
}
