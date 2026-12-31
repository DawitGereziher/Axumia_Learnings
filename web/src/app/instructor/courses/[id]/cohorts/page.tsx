'use client';

// Instructor: a course's cohorts (phase E, docs/COHORTS.md). Make a cohort, share its join
// code, add learners or mentors, schedule live classes, form study groups, set peer-reviewed
// work and group challenges, and act on reported posts.

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Users } from 'lucide-react';
import { useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';

interface Row { id: string; name: string; starts_on: string; ends_on: string; status: string; capacity: number; members: number; join_code?: string }
interface Reported { id: string; body: string; group: { name: string } }

const card: React.CSSProperties = {
  background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.25rem', marginBottom: '1rem',
};
const field: React.CSSProperties = {
  padding: '0.5rem 0.65rem', borderRadius: 8, border: '1px solid var(--card-border)', background: 'var(--bg-surface)', color: 'var(--text-primary)', font: 'inherit',
};
const grid: React.CSSProperties = { display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', alignItems: 'end' };

export default function InstructorCohortsPage() {
  const t = useTranslations('cohorts');
  const router = useRouter();
  const { id: courseId } = useParams<{ id: string }>();
  const { user, isLoading: authLoading } = useAuth();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [sel, setSel] = useState<string>('');
  const [notice, setNotice] = useState('');
  const [reported, setReported] = useState<Reported[]>([]);
  const [f, setF] = useState<Record<string, string>>({ cap: '40', size: '5', reviews: '2', dur: '60' });
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  useEffect(() => {
    if (!authLoading && !user) router.push(`/login?redirect=${encodeURIComponent(`/instructor/courses/${courseId}/cohorts`)}`);
  }, [authLoading, user, router, courseId]);

  const load = useCallback(() => {
    authFetch(`/api/cohorts/course/${courseId}`).then((r) => (r.ok ? r.json() : Promise.reject(r))).then((d: Row[]) => {
      setRows(d);
      setSel((s) => s || d[0]?.id || '');
    }).catch(() => setFailed(true));
  }, [courseId]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads this page's data from the API
  useEffect(() => { if (user) load(); }, [user, load]);

  useEffect(() => {
    if (!sel) return;
    authFetch(`/api/cohorts/${sel}/reported-posts`).then((r) => (r.ok ? r.json() : [])).then(setReported).catch(() => setReported([]));
  }, [sel]);

  const call = async (path: string, method: string, body?: unknown, ok?: string) => {
    setNotice('');
    const res = await authFetch(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) {
      setNotice(typeof j?.message === 'string' ? j.message : Array.isArray(j?.message) ? j.message.join(', ') : t('failed'));
      return null;
    }
    if (ok) setNotice(ok);
    load();
    return j;
  };

  const create = (e: React.FormEvent) => {
    e.preventDefault();
    void call('/api/cohorts', 'POST', { course_id: courseId, name: f.name, starts_on: f.starts, ends_on: f.ends, capacity: Number(f.cap), status: 'open' }, t('created'));
  };

  if (authLoading || (!rows && !failed)) return <PageTemplate><LoadingState /></PageTemplate>;
  if (failed || !rows) return <PageTemplate><ErrorState /></PageTemplate>;
  const c = rows.find((r) => r.id === sel);

  return (
    <PageTemplate>
      <div style={{ maxWidth: 960, margin: '0 auto', padding: '2rem 1rem' }}>
        <Link href={`/instructor/courses/${courseId}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)', textDecoration: 'none', marginBottom: '1rem' }}>
          <ArrowLeft aria-hidden="true" size={16} /> {t('backToCourse')}
        </Link>
        <h1 style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '1.6rem', margin: '0 0 0.5rem' }}>
          <Users aria-hidden="true" size={24} /> {t('manageTitle')}
        </h1>
        <p style={{ color: 'var(--text-secondary)', margin: '0 0 1rem' }}>{t('manageIntro')}</p>
        {notice && <p role="status" style={{ fontWeight: 600 }}>{notice}</p>}

        <form onSubmit={create} style={card} aria-labelledby="m-new">
          <h2 id="m-new" style={{ margin: '0 0 0.75rem', fontSize: '1.1rem' }}>{t('newCohort')}</h2>
          <div style={grid}>
            <label style={{ display: 'grid', gap: 4 }}>{t('name')}<input required minLength={2} value={f.name ?? ''} onChange={set('name')} style={field} /></label>
            <label style={{ display: 'grid', gap: 4 }}>{t('startsOn')}<input required type="date" value={f.starts ?? ''} onChange={set('starts')} style={field} /></label>
            <label style={{ display: 'grid', gap: 4 }}>{t('endsOn')}<input required type="date" value={f.ends ?? ''} onChange={set('ends')} style={field} /></label>
            <label style={{ display: 'grid', gap: 4 }}>{t('capacity')}<input type="number" min={2} max={1000} value={f.cap} onChange={set('cap')} style={field} /></label>
            <div><button type="submit" className="btn-primary">{t('create')}</button></div>
          </div>
        </form>

        {rows.length > 0 && (
          <div style={card}>
            <label style={{ display: 'grid', gap: 4, fontWeight: 600 }}>
              {t('cohort')}
              <select value={sel} onChange={(e) => setSel(e.target.value)} style={field}>
                {rows.map((r) => <option key={r.id} value={r.id}>{r.name} ({t('memberCount', { count: r.members, capacity: r.capacity })})</option>)}
              </select>
            </label>
            {c && (
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginTop: '0.75rem' }}>
                <span>{t('code', { code: c.join_code ?? '' })}</span>
                <label>
                  <span className="sr-only">{t('status')}</span>
                  <select value={c.status} onChange={(e) => call(`/api/cohorts/${c.id}`, 'PATCH', { status: e.target.value }, t('saved'))} style={field}>
                    {['draft', 'open', 'running', 'finished'].map((s) => <option key={s} value={s}>{t(`statuses.${s}`)}</option>)}
                  </select>
                </label>
                <Link href={`/cohorts/${c.id}`}>{t('openAsMember')}</Link>
              </div>
            )}
          </div>
        )}

        {c && (
          <>
            <section style={card} aria-labelledby="m-people">
              <h2 id="m-people" style={{ margin: '0 0 0.75rem', fontSize: '1.1rem' }}>{t('peopleTitle')}</h2>
              <div style={grid}>
                <label style={{ display: 'grid', gap: 4 }}>{t('email')}<input type="email" value={f.email ?? ''} onChange={set('email')} style={field} /></label>
                <label style={{ display: 'grid', gap: 4 }}>{t('role')}
                  <select value={f.role ?? 'learner'} onChange={set('role')} style={field}>
                    <option value="learner">{t('roles.learner')}</option>
                    <option value="mentor">{t('roles.mentor')}</option>
                  </select>
                </label>
                <div><button type="button" className="btn-primary" disabled={!f.email} onClick={() => call(`/api/cohorts/${c.id}/members`, 'POST', { email: f.email, role: f.role ?? 'learner' }, t('added'))}>{t('add')}</button></div>
              </div>
              <div style={{ ...grid, marginTop: '0.75rem' }}>
                <label style={{ display: 'grid', gap: 4 }}>{t('groupSizeLabel')}<input type="number" min={2} max={12} value={f.size} onChange={set('size')} style={field} /></label>
                <div><button type="button" className="btn-ghost" onClick={() => { if (window.confirm(t('regroupConfirm'))) void call(`/api/cohorts/${c.id}/groups/auto`, 'POST', { size: Number(f.size) }, t('grouped')); }}>{t('formGroups')}</button></div>
              </div>
              <p style={{ margin: '0.5rem 0 0', fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('groupsNote')}</p>
            </section>

            <section style={card} aria-labelledby="m-class">
              <h2 id="m-class" style={{ margin: '0 0 0.75rem', fontSize: '1.1rem' }}>{t('scheduleClass')}</h2>
              <div style={grid}>
                <label style={{ display: 'grid', gap: 4 }}>{t('classTitle')}<input value={f.ctitle ?? ''} onChange={set('ctitle')} style={field} /></label>
                <label style={{ display: 'grid', gap: 4 }}>{t('startsAt')}<input type="datetime-local" value={f.cstart ?? ''} onChange={set('cstart')} style={field} /></label>
                <label style={{ display: 'grid', gap: 4 }}>{t('durationMin')}<input type="number" min={10} max={480} value={f.dur} onChange={set('dur')} style={field} /></label>
                <label style={{ display: 'grid', gap: 4 }}>{t('meetingLink')}<input type="url" placeholder="https://meet.google.com/…" value={f.link ?? ''} onChange={set('link')} style={field} /></label>
                <div><button type="button" className="btn-primary" disabled={!f.ctitle || !f.cstart}
                  onClick={() => call(`/api/cohorts/${c.id}/classes`, 'POST', { title: f.ctitle, starts_at: new Date(f.cstart).toISOString(), duration_min: Number(f.dur), ...(f.link ? { meeting_link: f.link } : {}) }, t('classScheduled'))}>{t('schedule')}</button></div>
              </div>
            </section>

            <section style={card} aria-labelledby="m-work">
              <h2 id="m-work" style={{ margin: '0 0 0.75rem', fontSize: '1.1rem' }}>{t('newAssignment')}</h2>
              <div style={grid}>
                <label style={{ display: 'grid', gap: 4 }}>{t('assignmentTitle')}<input value={f.atitle ?? ''} onChange={set('atitle')} style={field} /></label>
                <label style={{ display: 'grid', gap: 4 }}>{t('dueAt')}<input type="datetime-local" value={f.adue ?? ''} onChange={set('adue')} style={field} /></label>
                <label style={{ display: 'grid', gap: 4 }}>{t('reviewsEach')}<input type="number" min={1} max={5} value={f.reviews} onChange={set('reviews')} style={field} /></label>
              </div>
              <label style={{ display: 'grid', gap: 4, marginTop: 8 }}>{t('instructions')}<textarea rows={3} value={f.ainstr ?? ''} onChange={set('ainstr')} style={field} /></label>
              <label style={{ display: 'grid', gap: 4, marginTop: 8 }}>{t('rubricLines')}<textarea rows={3} placeholder={t('rubricPlaceholder')} value={f.arubric ?? ''} onChange={set('arubric')} style={field} /></label>
              <button type="button" className="btn-primary" style={{ marginTop: 8 }} disabled={!f.atitle || !f.adue || !f.ainstr || !f.arubric}
                onClick={() => {
                  const rubric = (f.arubric ?? '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
                    const m = /^(.*?)[\s:]+(\d+)$/.exec(l);
                    return m ? { criterion: m[1].trim(), max: Number(m[2]) } : { criterion: l, max: 5 };
                  });
                  void call(`/api/cohorts/${c.id}/assignments`, 'POST', { title: f.atitle, instructions: f.ainstr, due_at: new Date(f.adue).toISOString(), reviews_per_submission: Number(f.reviews), rubric }, t('assignmentCreated'));
                }}>{t('createAssignment')}</button>
            </section>

            <section style={card} aria-labelledby="m-challenge">
              <h2 id="m-challenge" style={{ margin: '0 0 0.75rem', fontSize: '1.1rem' }}>{t('newChallenge')}</h2>
              <div style={grid}>
                <label style={{ display: 'grid', gap: 4 }}>{t('challengeTitle')}<input value={f.htitle ?? ''} onChange={set('htitle')} style={field} /></label>
                <label style={{ display: 'grid', gap: 4 }}>{t('goalLabel')}
                  <select value={f.hgoal ?? 'practice_answers'} onChange={set('hgoal')} style={field}>
                    <option value="practice_answers">{t('goals.practice_answers')}</option>
                    <option value="lessons_completed">{t('goals.lessons_completed')}</option>
                  </select>
                </label>
                <label style={{ display: 'grid', gap: 4 }}>{t('target')}<input type="number" min={1} value={f.htarget ?? ''} onChange={set('htarget')} style={field} /></label>
                <label style={{ display: 'grid', gap: 4 }}>{t('startsAt')}<input type="datetime-local" value={f.hstart ?? ''} onChange={set('hstart')} style={field} /></label>
                <label style={{ display: 'grid', gap: 4 }}>{t('endsAt')}<input type="datetime-local" value={f.hend ?? ''} onChange={set('hend')} style={field} /></label>
                <div><button type="button" className="btn-primary" disabled={!f.htitle || !f.htarget || !f.hstart || !f.hend}
                  onClick={() => call(`/api/cohorts/${c.id}/challenges`, 'POST', { title: f.htitle, goal: f.hgoal ?? 'practice_answers', target: Number(f.htarget), starts_at: new Date(f.hstart).toISOString(), ends_at: new Date(f.hend).toISOString() }, t('challengeCreated'))}>{t('createChallenge')}</button></div>
              </div>
            </section>

            <section style={card} aria-labelledby="m-reports">
              <h2 id="m-reports" style={{ margin: '0 0 0.75rem', fontSize: '1.1rem' }}>{t('reportedTitle')}</h2>
              {reported.length === 0 ? <p style={{ margin: 0, color: 'var(--text-secondary)' }}>{t('noReported')}</p> : (
                <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}>
                  {reported.map((p) => (
                    <li key={p.id}>
                      <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{p.group.name}</span>
                      <p style={{ margin: '0.2rem 0', whiteSpace: 'pre-wrap' }}>{p.body}</p>
                      <button type="button" className="btn-ghost" onClick={async () => { await call(`/api/cohorts/posts/${p.id}/hide`, 'PATCH', undefined, t('hidden')); setReported((l) => l.filter((x) => x.id !== p.id)); }}>{t('hide')}</button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </PageTemplate>
  );
}
