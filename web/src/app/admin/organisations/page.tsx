'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';
import { errMsg, panel, useAdmin } from '@/components/admin/shared';
import { authFetch } from '@/lib/auth';
import { del, orgJson, patch, post } from '@/lib/organisations';

interface Row { id: string; name: string; status: string; seat_limit: number; members: number; courses: number }
interface CourseHit { id: string; title: string }

const input: React.CSSProperties = { borderRadius: 8, border: '1px solid var(--card-border)', padding: '0.45rem 0.6rem', background: 'var(--bg-secondary)', color: 'var(--text-primary)', font: 'inherit' };

/** Organisations (checklist part 33): set one up, change its seats, suspend it, choose its courses. */
export default function AdminOrganisationsPage() {
  const t = useTranslations('pages.adminOrganisations');
  const { showToast } = useAdmin();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [form, setForm] = useState({ name: '', seat_limit: '25', owner_email: '' });
  const [open, setOpen] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [hits, setHits] = useState<CourseHit[]>([]);
  const [overview, setOverview] = useState<{ courses: CourseHit[] } | null>(null);

  const load = useCallback(() => {
    orgJson<Row[]>('/admin').then(setRows).catch((e) => showToast(errMsg(e), false));
  }, [showToast]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!open) return;
    orgJson<{ courses: CourseHit[] }>(`/${open}`).then(setOverview).catch(() => setOverview({ courses: [] }));
  }, [open]);

  useEffect(() => {
    if (search.trim().length < 2) return;
    const timer = setTimeout(() => {
      authFetch(`/api/courses?search=${encodeURIComponent(search.trim())}&limit=8`)
        .then((r) => (r.ok ? r.json() : { data: [] }))
        .then((d) => setHits(Array.isArray(d?.data) ? d.data : []))
        .catch(() => setHits([]));
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const run = async (fn: () => Promise<unknown>, done: string) => {
    try {
      await fn();
      showToast(done);
      load();
      if (open) orgJson<{ courses: CourseHit[] }>(`/${open}`).then(setOverview).catch(() => undefined);
    } catch (e) {
      showToast(errMsg(e), false);
    }
  };

  const create = (e: React.FormEvent) => {
    e.preventDefault();
    run(() => orgJson('/admin', post({ ...form, seat_limit: Number(form.seat_limit) })), t('created', { email: form.owner_email }));
    setForm({ name: '', seat_limit: '25', owner_email: '' });
  };

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      <form onSubmit={create} style={{ ...panel, padding: '1.25rem', display: 'grid', gap: '0.6rem' }}>
        <h2 style={{ margin: 0, fontSize: '1.05rem' }}>{t('newHeading')}</h2>
        <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>{t('newHint')}</p>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'end' }}>
          <label style={{ fontSize: '0.8rem' }}>{t('name')}<br /><input required minLength={2} maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} style={input} /></label>
          <label style={{ fontSize: '0.8rem' }}>{t('seats')}<br /><input required type="number" min={1} max={100000} value={form.seat_limit} onChange={(e) => setForm({ ...form, seat_limit: e.target.value })} style={{ ...input, width: 110 }} /></label>
          <label style={{ fontSize: '0.8rem' }}>{t('ownerEmail')}<br /><input required type="email" value={form.owner_email} onChange={(e) => setForm({ ...form, owner_email: e.target.value })} style={input} /></label>
          <button type="submit" className="btn-primary" style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}>{t('create')}</button>
        </div>
      </form>

      <div style={{ ...panel, padding: '1.25rem' }}>
        <h2 style={{ margin: '0 0 0.75rem', fontSize: '1.05rem' }}>{t('listHeading')}</h2>
        {!rows ? <Loader2 className="spin" size={20} aria-label={t('loading')} /> : rows.length === 0 ? <p style={{ color: 'var(--text-muted)' }}>{t('empty')}</p> : (
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.6rem' }}>
            {rows.map((o) => (
              <li key={o.id} style={{ border: '1px solid var(--card-border)', borderRadius: 12, padding: '0.8rem 1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  <div>
                    <strong>{o.name}</strong>{o.status !== 'active' && <span style={{ color: 'var(--warning)', marginInlineStart: 6, fontSize: '0.8rem' }}>{t('suspended')}</span>}
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('summary', { members: o.members, seats: o.seat_limit, courses: o.courses })}</div>
                  </div>
                  <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                    <Link href={`/admin/organisations/${o.id}`} className="btn-ghost" style={{ fontSize: '0.8rem', padding: '0.35rem 0.8rem', borderRadius: 999 }}>{t('enterprise')}</Link>
                    <button type="button" className="btn-ghost" aria-expanded={open === o.id} onClick={() => { setOpen(open === o.id ? null : o.id); setSearch(''); setHits([]); }} style={{ fontSize: '0.8rem', padding: '0.35rem 0.8rem', borderRadius: 999 }}>{t('courses')}</button>
                    <button type="button" className="btn-ghost" onClick={() => { const v = prompt(t('seatsPrompt'), String(o.seat_limit)); if (v) run(() => orgJson(`/admin/${o.id}`, patch({ seat_limit: Number(v) })), t('saved')); }} style={{ fontSize: '0.8rem', padding: '0.35rem 0.8rem', borderRadius: 999 }}>{t('changeSeats')}</button>
                    <button type="button" className="btn-ghost" onClick={() => run(() => orgJson(`/admin/${o.id}`, patch({ status: o.status === 'active' ? 'suspended' : 'active' })), t('saved'))} style={{ fontSize: '0.8rem', padding: '0.35rem 0.8rem', borderRadius: 999 }}>{o.status === 'active' ? t('suspend') : t('restore')}</button>
                  </div>
                </div>
                {open === o.id && (
                  <div style={{ marginTop: '0.75rem', display: 'grid', gap: '0.5rem' }}>
                    <ul style={{ margin: 0, paddingInlineStart: '1.1rem', fontSize: '0.85rem' }}>
                      {(overview?.courses ?? []).map((c) => (
                        <li key={c.id}>{c.title}{' '}
                          <button type="button" onClick={() => { if (confirm(t('removeCourseConfirm'))) run(() => orgJson(`/admin/${o.id}/courses/${c.id}`, del), t('saved')); }} style={{ background: 'none', border: 0, color: 'var(--error)', cursor: 'pointer', fontSize: '0.78rem' }}>{t('removeCourse')}</button>
                        </li>
                      ))}
                      {overview && overview.courses.length === 0 && <li style={{ listStyle: 'none', marginInlineStart: '-1.1rem', color: 'var(--text-muted)' }}>{t('noCourses')}</li>}
                    </ul>
                    <label style={{ fontSize: '0.8rem' }}>{t('addCourse')}<br /><input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('searchCourses')} style={{ ...input, width: '100%', maxWidth: 360 }} /></label>
                    {hits.length > 0 && (
                      <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.25rem' }}>
                        {hits.map((h) => (
                          <li key={h.id}><button type="button" className="btn-ghost" onClick={() => run(() => orgJson(`/admin/${o.id}/courses`, post({ course_id: h.id })), t('courseAdded', { title: h.title }))} style={{ fontSize: '0.8rem', padding: '0.3rem 0.7rem', borderRadius: 8 }}>+ {h.title}</button></li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
