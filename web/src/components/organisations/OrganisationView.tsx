'use client';

// An organisation for its owners and admins (checklist part 33): seats, members and invitations,
// handing out courses, and each member's progress.

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { ArrowLeft, Download } from 'lucide-react';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/context/AuthContext';
import { del, downloadOrgReport, orgJson, patch, post, type OrgRole } from '@/lib/organisations';

interface Overview {
  id: string;
  name: string;
  status: string;
  your_role: OrgRole;
  seats: { limit: number; members: number; invites: number; used: number };
  courses: { id: string; title: string; slug: string; assigned: number }[];
}
interface Person { id: string; first_name?: string | null; last_name?: string | null; email?: string | null }
interface Members {
  members: { user: Person; role: OrgRole; joined_at: string }[];
  invites: { id: string; email: string; role: OrgRole; expires_at: string }[];
}
interface ReportRow { user_id: string; name: string | null; email: string | null; course_id: string; course: string | null; progress_pct: number; completed_at: string | null; last_active_at: string | null }

const card: React.CSSProperties = { border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.25rem', background: 'var(--card-bg)' };
const th: React.CSSProperties = { textAlign: 'start', padding: '0.4rem', borderBottom: '1px solid var(--card-border)', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 };
const td: React.CSSProperties = { padding: '0.4rem', borderBottom: '1px solid var(--card-border)', fontSize: '0.85rem' };
const input: React.CSSProperties = { borderRadius: 8, border: '1px solid var(--card-border)', padding: '0.45rem 0.6rem', background: 'var(--bg-secondary)', color: 'var(--text-primary)', font: 'inherit' };

const fullName = (p: Person) => [p.first_name, p.last_name].filter(Boolean).join(' ') || p.email || '—';

export default function OrganisationView({ orgId }: { orgId: string }) {
  const t = useTranslations('organisations');
  const format = useFormatter();
  const router = useRouter();
  const { user, isLoading } = useAuth();
  const [org, setOrg] = useState<Overview | null>(null);
  const [people, setPeople] = useState<Members | null>(null);
  const [report, setReport] = useState<ReportRow[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [emails, setEmails] = useState('');
  const [inviteRole, setInviteRole] = useState<OrgRole>('member');
  const [course, setCourse] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isLoading && !user) router.push(`/login?redirect=${encodeURIComponent(`/organisations/${orgId}`)}`);
  }, [isLoading, user, router, orgId]);

  const load = useCallback(async () => {
    try {
      const [o, m, r] = await Promise.all([
        orgJson<Overview>(`/${orgId}`, {}, t('loadFailed')),
        orgJson<Members>(`/${orgId}/members`, {}, t('loadFailed')),
        orgJson<ReportRow[]>(`/${orgId}/report`, {}, t('loadFailed')),
      ]);
      setOrg(o);
      setPeople(m);
      setReport(r);
      setCourse((c) => c || o.courses[0]?.id || '');
    } catch (e) {
      setError((e instanceof Error && e.message) || t('loadFailed'));
    }
  }, [orgId, t]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (user) load(); }, [user, load]);

  const act = async (fn: () => Promise<unknown>, done: (r: never) => string) => {
    setBusy(true);
    setNotice('');
    try {
      const r = await fn();
      setNotice(done(r as never));
      await load();
    } catch (e) {
      setNotice((e instanceof Error && e.message) || t('actionFailed'));
    } finally {
      setBusy(false);
    }
  };

  const sendInvites = (e: React.FormEvent) => {
    e.preventDefault();
    const list = emails.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
    if (!list.length) return;
    act(() => orgJson(`/${orgId}/invites`, post({ emails: list, role: inviteRole })), (r: { invited: string[]; already_members: string[] }) => {
      setEmails('');
      return t('invitesSent', { sent: r.invited.length, skipped: r.already_members.length });
    });
  };

  const assign = (e: React.FormEvent) => {
    e.preventDefault();
    if (!course || picked.size === 0) return;
    act(() => orgJson(`/${orgId}/assignments`, post({ course_id: course, user_ids: [...picked] })), (r: { assigned: number; already_had_access: number }) => {
      setPicked(new Set());
      return t('assigned', { assigned: r.assigned, had: r.already_had_access });
    });
  };

  const canManage = (target: OrgRole) => org?.your_role === 'owner' || (org?.your_role === 'admin' && target !== 'owner');

  if (error) return <PageTemplate><div style={{ maxWidth: 900, margin: '2rem auto', padding: '0 1rem' }}><ErrorState body={error} /></div></PageTemplate>;
  if (!org || !people) return <PageTemplate><LoadingState /></PageTemplate>;
  const seatsLeft = org.seats.limit - org.seats.used;

  return (
    <PageTemplate>
      <div style={{ maxWidth: 1000, margin: '0 auto', padding: '2rem 1rem 3rem', display: 'grid', gap: '1.25rem' }}>
        <Link href="/organisations" style={{ fontSize: '0.85rem', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <ArrowLeft size={14} aria-hidden="true" /> {t('title')}
        </Link>
        <div>
          <h1 style={{ fontSize: 'clamp(1.4rem, 3vw, 1.9rem)', fontWeight: 800, margin: 0 }}>{org.name}</h1>
          <p style={{ margin: '0.25rem 0 0', color: 'var(--text-muted)' }}>
            {t('seatsLine', { used: org.seats.used, limit: org.seats.limit, invites: org.seats.invites })}
          </p>
          {(org.your_role === 'owner' || org.your_role === 'admin') && (
            <p style={{ margin: '0.5rem 0 0' }}>
              <Link href={`/organisations/${orgId}/dashboard`} style={{ fontWeight: 700 }}>{t('dashboardLink')}</Link>
              {' · '}
              <Link href={`/organisations/${orgId}/exams`} style={{ fontWeight: 700 }}>{t('examResultsLink')}</Link>
              {' · '}
              <Link href={`/organisations/${orgId}/jobs`} style={{ fontWeight: 700 }}>{t('jobsLink')}</Link>
              {' · '}
              <Link href={`/organisations/${orgId}/billing`} style={{ fontWeight: 700 }}>{t('billingLink')}</Link>
              {org.your_role === 'owner' && (
                <>
                  {' · '}
                  <Link href={`/organisations/${orgId}/sso`} style={{ fontWeight: 700 }}>{t('ssoLink')}</Link>
                </>
              )}
            </p>
          )}
        </div>
        {notice && <p role="status" style={{ margin: 0 }}>{notice}</p>}

        <section style={card} aria-labelledby="org-invite">
          <h2 id="org-invite" style={{ margin: '0 0 0.5rem', fontSize: '1rem' }}>{t('inviteHeading')}</h2>
          <form onSubmit={sendInvites} style={{ display: 'grid', gap: '0.5rem' }}>
            <label style={{ fontSize: '0.82rem', fontWeight: 600 }}>
              {t('emailsLabel')}
              <textarea value={emails} onChange={(e) => setEmails(e.target.value)} rows={3} placeholder="name@example.com, other@example.com" style={{ ...input, width: '100%', marginTop: 4 }} />
            </label>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <label style={{ fontSize: '0.82rem' }}>
                {t('roleLabel')}{' '}
                <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as OrgRole)} style={input}>
                  <option value="member">{t('role.member')}</option>
                  <option value="admin">{t('role.admin')}</option>
                  {org.your_role === 'owner' && <option value="owner">{t('role.owner')}</option>}
                </select>
              </label>
              <button type="submit" className="btn-primary" disabled={busy || seatsLeft <= 0} style={{ padding: '0.45rem 1rem', fontSize: '0.85rem' }}>{t('sendInvites')}</button>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{seatsLeft > 0 ? t('seatsLeft', { count: seatsLeft }) : t('noSeats')}</span>
            </div>
          </form>
        </section>

        <section style={card} aria-labelledby="org-members">
          <h2 id="org-members" style={{ margin: '0 0 0.5rem', fontSize: '1rem' }}>{t('membersHeading')}</h2>
          <form onSubmit={assign}>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr>
                  <th scope="col" style={th}><span className="sr-only">{t('choose')}</span></th>
                  <th scope="col" style={th}>{t('person')}</th>
                  <th scope="col" style={th}>{t('roleLabel')}</th>
                  <th scope="col" style={th}>{t('joined')}</th>
                  <th scope="col" style={th}><span className="sr-only">{t('actions')}</span></th>
                </tr></thead>
                <tbody>
                  {people.members.map((m) => (
                    <tr key={m.user.id}>
                      <td style={td}>
                        <input type="checkbox" aria-label={t('chooseName', { name: fullName(m.user) })} checked={picked.has(m.user.id)} onChange={(e) => setPicked((s) => { const n = new Set(s); if (e.target.checked) n.add(m.user.id); else n.delete(m.user.id); return n; })} />
                      </td>
                      <th scope="row" style={{ ...td, fontWeight: 500 }}>{fullName(m.user)}<span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)' }}>{m.user.email}</span></th>
                      <td style={td}>
                        {canManage(m.role) && m.user.id !== user?.id ? (
                          <select aria-label={t('roleFor', { name: fullName(m.user) })} value={m.role} onChange={(e) => act(() => orgJson(`/${orgId}/members/${m.user.id}`, patch({ role: e.target.value })), () => t('roleChanged'))} style={input}>
                            <option value="member">{t('role.member')}</option>
                            <option value="admin">{t('role.admin')}</option>
                            {org.your_role === 'owner' && <option value="owner">{t('role.owner')}</option>}
                          </select>
                        ) : t(`role.${m.role}`)}
                      </td>
                      <td style={td}>{format.dateTime(new Date(m.joined_at), { dateStyle: 'medium' })}</td>
                      <td style={td}>
                        {canManage(m.role) && m.user.id !== user?.id && (
                          <button type="button" className="btn-ghost" onClick={() => { if (confirm(t('removeConfirm', { name: fullName(m.user) }))) act(() => orgJson(`/${orgId}/members/${m.user.id}`, del), () => t('removed')); }} style={{ fontSize: '0.78rem', padding: '0.3rem 0.7rem', borderRadius: 999 }}>{t('remove')}</button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {people.invites.map((i) => (
                    <tr key={i.id}>
                      <td style={td} />
                      <th scope="row" style={{ ...td, fontWeight: 500 }}>{i.email}<span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('invitedUntil', { date: format.dateTime(new Date(i.expires_at), { dateStyle: 'medium' }) })}</span></th>
                      <td style={td}>{t(`role.${i.role}`)}</td>
                      <td style={td}>—</td>
                      <td style={td}>
                        <button type="button" className="btn-ghost" onClick={() => act(() => orgJson(`/${orgId}/invites/${i.id}`, del), () => t('inviteCancelled'))} style={{ fontSize: '0.78rem', padding: '0.3rem 0.7rem', borderRadius: 999 }}>{t('cancelInvite')}</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {org.courses.length > 0 ? (
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap', marginTop: '0.75rem' }}>
                <label style={{ fontSize: '0.82rem' }}>
                  {t('giveCourse')}{' '}
                  <select value={course} onChange={(e) => setCourse(e.target.value)} style={input}>
                    {org.courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                  </select>
                </label>
                <button type="submit" className="btn-primary" disabled={busy || picked.size === 0} style={{ padding: '0.45rem 1rem', fontSize: '0.85rem' }}>
                  {t('giveTo', { count: picked.size })}
                </button>
              </div>
            ) : (
              <p style={{ margin: '0.75rem 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>{t('noCourses')}</p>
            )}
          </form>
        </section>

        <section style={card} aria-labelledby="org-report">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <h2 id="org-report" style={{ margin: 0, fontSize: '1rem' }}>{t('reportHeading')}</h2>
            <button type="button" className="btn-ghost" onClick={async () => { if (!(await downloadOrgReport(orgId))) setNotice(t('downloadFailed')); }} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: '0.8rem', padding: '0.35rem 0.8rem', borderRadius: 999 }}>
              <Download size={14} aria-hidden="true" /> {t('downloadCsv')}
            </button>
          </div>
          {report.length === 0 ? <p style={{ margin: '0.75rem 0 0', color: 'var(--text-muted)', fontSize: '0.85rem' }}>{t('reportEmpty')}</p> : (
            <div style={{ overflowX: 'auto', marginTop: '0.75rem' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr>
                  <th scope="col" style={th}>{t('person')}</th>
                  <th scope="col" style={th}>{t('course')}</th>
                  <th scope="col" style={{ ...th, textAlign: 'end' }}>{t('progress')}</th>
                  <th scope="col" style={th}>{t('lastActive')}</th>
                  <th scope="col" style={th}><span className="sr-only">{t('actions')}</span></th>
                </tr></thead>
                <tbody>
                  {report.map((r) => (
                    <tr key={`${r.user_id}-${r.course_id}`}>
                      <th scope="row" style={{ ...td, fontWeight: 500 }}>{r.name ?? r.email}</th>
                      <td style={td}>{r.course}</td>
                      <td style={{ ...td, textAlign: 'end' }}>{r.completed_at ? t('finished') : t('pct', { value: r.progress_pct })}</td>
                      <td style={td}>{r.last_active_at ? format.dateTime(new Date(r.last_active_at), { dateStyle: 'medium' }) : t('notStarted')}</td>
                      <td style={td}>
                        <button type="button" className="btn-ghost" onClick={() => { if (confirm(t('takeBackConfirm'))) act(() => orgJson(`/${orgId}/assignments/${r.course_id}/${r.user_id}`, del), () => t('takenBack')); }} style={{ fontSize: '0.75rem', padding: '0.25rem 0.6rem', borderRadius: 999 }}>{t('takeBack')}</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </PageTemplate>
  );
}
