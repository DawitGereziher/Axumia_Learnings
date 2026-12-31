'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { errMsg, useAdmin } from '@/components/admin/shared';
import { API, authFetch } from '@/lib/auth';
import type { SkillNode } from '@/lib/practice';

async function call(path: string, method: string, body?: unknown) {
  const res = await authFetch(`${API}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(typeof data?.message === 'string' ? data.message : `HTTP ${res.status}`);
  return data;
}

/** The skills map (phase A): import the curriculum, add, rename, switch off. */
export default function AdminSkillsPage() {
  const tr = useTranslations('pages.admin');
  const { showToast } = useAdmin();
  const [skills, setSkills] = useState<(SkillNode & { is_active?: boolean })[]>([]);
  const [json, setJson] = useState('');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [slug, setSlug] = useState('');
  const [name, setName] = useState('');
  const [nameAm, setNameAm] = useState('');
  const [parent, setParent] = useState('');

  const load = useCallback(async () => {
    try {
      const d = await fetch(`${API}/api/skills`).then((r) => r.json());
      setSkills(d.skills ?? []);
    } catch (e) { showToast(errMsg(e), false); }
  }, [showToast]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads this page's data from the API
  useEffect(() => { void load(); }, [load]);

  const byId = useMemo(() => new Map(skills.map((s) => [s.id, s])), [skills]);
  const pathOf = (s: SkillNode) => {
    const parts = [s.name];
    let p = s.parent_id ? byId.get(s.parent_id) : undefined;
    while (p && parts.length < 6) { parts.unshift(p.name); p = p.parent_id ? byId.get(p.parent_id) : undefined; }
    return parts.join(' › ');
  };
  const shown = skills.filter((s) => !q.trim() || pathOf(s).toLowerCase().includes(q.trim().toLowerCase())).slice(0, 200);

  const doImport = async () => {
    let rows: unknown;
    try { rows = JSON.parse(json); } catch { showToast(tr('skillsJsonInvalid'), false); return; }
    setBusy(true);
    try {
      const r = await call('/skills/admin/import', 'POST', { skills: Array.isArray(rows) ? rows : (rows as { skills?: unknown }).skills });
      showToast(tr('skillsImported', { created: r.created, updated: r.updated }));
      setJson('');
      await load();
    } catch (e) { showToast(errMsg(e), false); } finally { setBusy(false); }
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const p = parent ? byId.get(parent) : undefined;
      await call('/skills/admin', 'POST', {
        slug, name, name_am: nameAm || null, parent_id: parent || null,
        framework: p?.framework, subject: p?.subject, grade: p?.grade,
      });
      showToast(tr('skillAdded'));
      setSlug(''); setName(''); setNameAm('');
      await load();
    } catch (e) { showToast(errMsg(e), false); } finally { setBusy(false); }
  };

  const remove = async (s: SkillNode) => {
    if (!confirm(tr('skillRemoveConfirm', { name: s.name }))) return;
    try {
      const r = await call(`/skills/admin/${s.id}`, 'DELETE');
      showToast(r.deleted ? tr('skillDeleted') : tr('skillSwitchedOff'));
      await load();
    } catch (e) { showToast(errMsg(e), false); }
  };

  const field: React.CSSProperties = { padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid var(--card-border)', background: 'var(--bg-surface)', color: 'var(--text-primary)' };

  return (
    <div>
      <h1 style={{ fontSize: '1.4rem', fontWeight: 800, margin: '0 0 0.25rem' }}>{tr('skillsTitle')}</h1>
      <p style={{ color: 'var(--text-secondary)', margin: '0 0 1rem' }}>{tr('skillsIntro')}</p>
      <p style={{ margin: '0 0 1rem' }}>
        <Link href="/instructor/question-banks" style={{ color: 'var(--accent-text)', fontWeight: 700 }}>{tr('skillsBanksLink')}</Link>
      </p>

      <details style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 12, padding: '1rem', marginBottom: '1rem' }}>
        <summary style={{ cursor: 'pointer', fontWeight: 700 }}>{tr('skillsImportTitle')}</summary>
        <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{tr('skillsImportHint')}</p>
        <label htmlFor="skills-json" className="sr-only">{tr('skillsImportTitle')}</label>
        <textarea id="skills-json" rows={6} value={json} onChange={(e) => setJson(e.target.value)} style={{ ...field, width: '100%', fontFamily: 'monospace', fontSize: '0.8rem' }} />
        <button className="btn-primary" style={{ marginTop: 8 }} disabled={busy || !json.trim()} onClick={doImport}>{tr('skillsImport')}</button>
      </details>

      <form onSubmit={add} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: '1rem' }}>
        <label style={{ display: 'grid', fontSize: '0.8rem', fontWeight: 700 }}>{tr('skillSlug')}
          <input value={slug} onChange={(e) => setSlug(e.target.value)} required pattern="[a-z0-9]+([.\-][a-z0-9]+)*" style={field} /></label>
        <label style={{ display: 'grid', fontSize: '0.8rem', fontWeight: 700 }}>{tr('skillName')}
          <input value={name} onChange={(e) => setName(e.target.value)} required style={field} /></label>
        <label style={{ display: 'grid', fontSize: '0.8rem', fontWeight: 700 }}>{tr('skillNameAm')}
          <input value={nameAm} onChange={(e) => setNameAm(e.target.value)} style={field} /></label>
        <label style={{ display: 'grid', fontSize: '0.8rem', fontWeight: 700 }}>{tr('skillParent')}
          <select value={parent} onChange={(e) => setParent(e.target.value)} style={{ ...field, maxWidth: 320 }}>
            <option value="">{tr('skillNoParent')}</option>
            {skills.map((s) => <option key={s.id} value={s.id}>{pathOf(s)}</option>)}
          </select></label>
        <button className="btn-primary" type="submit" disabled={busy}>{tr('skillAdd')}</button>
      </form>

      <label htmlFor="skills-filter" className="sr-only">{tr('skillsSearch')}</label>
      <input id="skills-filter" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('skillsSearch')} style={{ ...field, width: '100%', maxWidth: 420, marginBottom: '0.75rem' }} />
      <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{tr('skillsCount', { count: skills.length })}</p>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {shown.map((s) => (
          <li key={s.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '0.4rem 0', borderBottom: '1px solid var(--border-subtle)' }}>
            <span style={{ flex: 1, fontSize: '0.88rem' }}>{pathOf(s)}{s.name_am ? ` · ${s.name_am}` : ''}</span>
            <code style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{s.slug}</code>
            <button className="btn-ghost" style={{ fontSize: '0.78rem', padding: '0.2rem 0.6rem' }} onClick={() => remove(s)}
              aria-label={tr('skillRemove', { name: s.name })}>{tr('delete')}</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
