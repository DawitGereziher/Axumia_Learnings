'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';
import { api, errMsg, Pager, panel, useAdmin } from '@/components/admin/shared';

interface FlaggedSession {
  id: string;
  status: string;
  platform: string | null;
  session_started_at: string | null;
  session_ended_at: string | null;
  session_duration_m: number | null;
  session_flag: string | null;
  slot: { starts_at: string; ends_at: string } | null;
  student: { first_name: string | null; last_name: string | null; email: string } | null;
  instructor: { user: { first_name: string | null; last_name: string | null; email: string } } | null;
}

const PAGE = 20;

function name(p?: { first_name: string | null; last_name: string | null; email: string } | null) {
  if (!p) return '—';
  return `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim() || p.email;
}

/**
 * Tutoring sessions the meeting monitor flagged (never started, ended early, too short). The
 * instructor's payout for each waits until an admin clears the flag (checklist part 9: until
 * now there was no page for this, only the alert email).
 */
export default function AdminSessionFlagsPage() {
  const tr = useTranslations('pages.admin');
  const format = useFormatter();
  const { showToast } = useAdmin();
  const [rows, setRows] = useState<FlaggedSession[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await api.get(`/session-monitoring/sessions?flagged=true&limit=${PAGE}&page=${page}`);
      setRows(d.sessions || []);
      setTotal(Number(d.total ?? 0));
    } catch (e) {
      showToast(errMsg(e), false);
    } finally {
      setLoading(false);
    }
  }, [page, showToast]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads this page's data from the API
  useEffect(() => { void load(); }, [load]);

  const clear = async (s: FlaggedSession) => {
    if (!confirm(tr('clearFlagConfirm', { instructor: name(s.instructor?.user) }))) return;
    setBusy(s.id);
    try {
      await api.post(`/session-monitoring/sessions/${s.id}/clear-flag`);
      showToast(tr('flagCleared'));
      void load();
    } catch (e) {
      showToast(errMsg(e), false);
    } finally {
      setBusy(null);
    }
  };

  const when = (iso?: string | null) =>
    iso ? format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' }) : '—';

  return (
    <div>
      <h2 style={{ fontWeight: 800, fontSize: '1.25rem', marginBottom: '0.4rem' }}>{tr('sessionFlagsTitle')}</h2>
      <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', marginBottom: '1.25rem' }}>{tr('sessionFlagsIntro')}</p>
      <div style={{ ...panel, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
          <caption className="sr-only">{tr('sessionFlagsTitle')}</caption>
          <thead>
            <tr style={{ textAlign: 'left', color: 'var(--text-secondary)', textTransform: 'uppercase', fontSize: '0.72rem' }}>
              <th scope="col" style={{ padding: '0.8rem 1rem' }}>{tr('sessionBooked')}</th>
              <th scope="col" style={{ padding: '0.8rem 1rem' }}>{tr('instructor')}</th>
              <th scope="col" style={{ padding: '0.8rem 1rem' }}>{tr('student')}</th>
              <th scope="col" style={{ padding: '0.8rem 1rem' }}>{tr('sessionWhatHappened')}</th>
              <th scope="col" style={{ padding: '0.8rem 1rem' }}>{tr('actions')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id} style={{ borderTop: '1px solid var(--card-border)' }}>
                <td style={{ padding: '0.75rem 1rem', color: 'var(--text-secondary)' }}>{when(s.slot?.starts_at)}</td>
                <td style={{ padding: '0.75rem 1rem', color: 'var(--text-primary)' }}>{name(s.instructor?.user)}</td>
                <td style={{ padding: '0.75rem 1rem', color: 'var(--text-secondary)' }}>{name(s.student)}</td>
                <td style={{ padding: '0.75rem 1rem', color: 'var(--warning)' }}>
                  {tr(`sessionFlag.${s.session_flag ?? 'other'}`)}
                  <span style={{ display: 'block', color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
                    {s.session_started_at
                      ? tr('sessionRan', { start: when(s.session_started_at), minutes: s.session_duration_m ?? 0 })
                      : tr('sessionNeverStarted')}
                    {s.platform ? ` · ${s.platform}` : ''}
                  </span>
                </td>
                <td style={{ padding: '0.75rem 1rem' }}>
                  <button
                    type="button"
                    disabled={busy === s.id}
                    onClick={() => clear(s)}
                    style={{ padding: '0.35rem 0.7rem', borderRadius: 6, background: '#10b981', border: 'none', color: '#fff', fontWeight: 700, fontSize: '0.75rem', display: 'inline-flex', gap: '0.3rem', alignItems: 'center' }}
                  >
                    {busy === s.id ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
                    {tr('clearFlag')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && rows.length === 0 && (
          <p style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)', margin: 0 }}>{tr('noFlaggedSessions')}</p>
        )}
        {loading && (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '1.5rem' }}>
            <Loader2 className="animate-spin" size={22} aria-label={tr('loading')} />
          </div>
        )}
      </div>
      <Pager page={page} total={total} pageSize={PAGE} onPage={setPage} />
    </div>
  );
}
