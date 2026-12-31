'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Loader2, Search } from 'lucide-react';
import { api, errMsg, panel, useAdmin } from '@/components/admin/shared';

interface AuditRow {
  id: string;
  occurred_at: string;
  actor_id: string | null;
  actor_email: string | null;
  actor_role: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  outcome: string;
  metadata: unknown;
  ip: string | null;
  request_id: string | null;
}

interface Filters {
  action: string;
  targetType: string;
  targetId: string;
  actorId: string;
  from: string;
  to: string;
}

const EMPTY: Filters = { action: '', targetType: '', targetId: '', actorId: '', from: '', to: '' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The audit log (checklist part 9): security and admin events, newest first, with filters.
 * Full admins only; the server refuses limited admins too.
 */
export default function AdminAuditPage() {
  const tr = useTranslations('pages.admin');
  const format = useFormatter();
  const { showToast } = useAdmin();
  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async (f: Filters, after?: string) => {
    setLoading(true);
    const qs = new URLSearchParams({ limit: '50' });
    if (f.action) qs.set('action', f.action.trim());
    if (f.targetType) qs.set('targetType', f.targetType.trim());
    if (f.targetId) qs.set('targetId', f.targetId.trim());
    if (f.actorId && UUID.test(f.actorId.trim())) qs.set('actorId', f.actorId.trim());
    if (f.from) qs.set('from', new Date(`${f.from}T00:00:00`).toISOString());
    if (f.to) qs.set('to', new Date(`${f.to}T23:59:59.999`).toISOString());
    if (after) qs.set('cursor', after);
    try {
      const page = (await api.get(`/audit-logs?${qs}`)) as { items: AuditRow[]; nextCursor: string | null };
      setRows((prev) => (after ? [...prev, ...page.items] : page.items));
      setCursor(page.nextCursor);
    } catch (e) {
      showToast(errMsg(e), false);
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads this page's data from the API
  useEffect(() => { void load(filters); }, [filters, load]);

  const field = (key: keyof Filters, label: string, type = 'text', placeholder?: string) => (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 600, minWidth: 150, flex: '1 1 150px' }}>
      {label}
      <input
        type={type}
        value={draft[key]}
        placeholder={placeholder}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
        style={{ padding: '0.55rem 0.75rem', background: 'var(--overlay-1)', border: '1px solid var(--card-border)', borderRadius: 8, color: 'var(--text-primary)', fontWeight: 400 }}
      />
    </label>
  );

  return (
    <div>
      <h2 style={{ fontWeight: 800, fontSize: '1.25rem', marginBottom: '0.4rem' }}>{tr('auditTitle')}</h2>
      <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', marginBottom: '1.25rem' }}>{tr('auditIntro')}</p>

      <form
        onSubmit={(e) => { e.preventDefault(); setFilters(draft); }}
        style={{ ...panel, padding: '1rem 1.25rem', display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'flex-end', marginBottom: '1.25rem' }}
      >
        {field('action', tr('auditAction'), 'text', 'admin.user.role_changed')}
        {field('targetType', tr('auditTargetType'), 'text', 'user')}
        {field('targetId', tr('auditTargetId'))}
        {field('actorId', tr('auditActorId'))}
        {field('from', tr('auditFrom'), 'date')}
        {field('to', tr('auditTo'), 'date')}
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button type="submit" style={{ padding: '0.6rem 1rem', borderRadius: 8, background: '#d4af37', border: 'none', color: '#111', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
            <Search size={14} aria-hidden="true" /> {tr('auditApply')}
          </button>
          <button type="button" onClick={() => { setDraft(EMPTY); setFilters(EMPTY); }} style={{ padding: '0.6rem 1rem', borderRadius: 8, background: 'var(--overlay-1)', border: '1px solid var(--card-border)', color: 'var(--text-secondary)', fontWeight: 600 }}>
            {tr('auditClear')}
          </button>
        </div>
      </form>

      <div style={{ ...panel, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.83rem' }}>
          <caption className="sr-only">{tr('auditTitle')}</caption>
          <thead>
            <tr style={{ textAlign: 'left', color: 'var(--text-secondary)', textTransform: 'uppercase', fontSize: '0.72rem' }}>
              <th scope="col" style={{ padding: '0.8rem 1rem' }}>{tr('auditWhen')}</th>
              <th scope="col" style={{ padding: '0.8rem 1rem' }}>{tr('auditWho')}</th>
              <th scope="col" style={{ padding: '0.8rem 1rem' }}>{tr('auditAction')}</th>
              <th scope="col" style={{ padding: '0.8rem 1rem' }}>{tr('auditTarget')}</th>
              <th scope="col" style={{ padding: '0.8rem 1rem' }}>{tr('auditOutcome')}</th>
              <th scope="col" style={{ padding: '0.8rem 1rem' }}><span className="sr-only">{tr('auditDetails')}</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <React.Fragment key={row.id}>
                <tr style={{ borderTop: '1px solid var(--card-border)' }}>
                  <td style={{ padding: '0.7rem 1rem', whiteSpace: 'nowrap', color: 'var(--text-secondary)' }}>
                    <time dateTime={row.occurred_at}>{format.dateTime(new Date(row.occurred_at), { dateStyle: 'medium', timeStyle: 'medium' })}</time>
                  </td>
                  <td style={{ padding: '0.7rem 1rem', color: 'var(--text-primary)' }}>
                    {row.actor_email ?? (row.actor_id ? row.actor_id.slice(0, 8) : tr('auditSystem'))}
                    {row.actor_role && <span style={{ display: 'block', color: 'var(--text-secondary)', fontSize: '0.72rem' }}>{row.actor_role}</span>}
                  </td>
                  <td style={{ padding: '0.7rem 1rem', fontFamily: 'monospace', color: 'var(--text-primary)' }}>{row.action}</td>
                  <td style={{ padding: '0.7rem 1rem', color: 'var(--text-secondary)' }}>
                    {row.target_type ? `${row.target_type} ${row.target_id ? row.target_id.slice(0, 12) : ''}` : '—'}
                  </td>
                  <td style={{ padding: '0.7rem 1rem', fontWeight: 700, color: row.outcome === 'success' ? '#34d399' : row.outcome === 'denied' ? '#f59e0b' : '#f87171' }}>
                    {row.outcome}
                  </td>
                  <td style={{ padding: '0.7rem 1rem' }}>
                    <button
                      type="button"
                      aria-expanded={open === row.id}
                      onClick={() => setOpen(open === row.id ? null : row.id)}
                      style={{ background: 'none', border: '1px solid var(--card-border)', borderRadius: 6, color: 'var(--text-secondary)', padding: '0.25rem 0.55rem', fontSize: '0.75rem' }}
                    >
                      {open === row.id ? tr('auditHide') : tr('auditDetails')}
                    </button>
                  </td>
                </tr>
                {open === row.id && (
                  <tr>
                    <td colSpan={6} style={{ padding: '0 1rem 1rem' }}>
                      <pre style={{ margin: 0, padding: '0.85rem', background: 'var(--bg-primary)', borderRadius: 8, color: 'var(--text-secondary)', fontSize: '0.75rem', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                        {JSON.stringify({ metadata: row.metadata, target_id: row.target_id, actor_id: row.actor_id, ip: row.ip, request_id: row.request_id }, null, 2)}
                      </pre>
                    </td>
                  </tr>
                )}
              </React.Fragment>
            ))}
          </tbody>
        </table>
        {!loading && rows.length === 0 && (
          <p style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)', margin: 0 }}>{tr('auditEmpty')}</p>
        )}
        {loading && (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '1.5rem' }}>
            <Loader2 className="animate-spin" size={22} aria-label={tr('loading')} />
          </div>
        )}
      </div>

      {cursor && !loading && (
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: '1rem' }}>
          <button type="button" onClick={() => void load(filters, cursor)} style={{ padding: '0.6rem 1.2rem', borderRadius: 8, background: 'var(--overlay-1)', border: '1px solid var(--card-border)', color: 'var(--text-primary)', fontWeight: 600 }}>
            {tr('auditMore')}
          </button>
        </div>
      )}
    </div>
  );
}
