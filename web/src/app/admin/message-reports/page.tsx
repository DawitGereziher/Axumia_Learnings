'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';
import { authFetch } from '@/lib/auth';
import { apiError, errMsg, panel, useAdmin } from '@/components/admin/shared';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

interface ReportRow {
  id: string;
  reason: string;
  details: string | null;
  reporter_id: string;
  created_at: string;
  message: { id: string; sender_id: string; body: string | null; created_at: string };
  context: { id: string; sender_id: string; body: string | null; created_at: string }[];
}

/**
 * Reported private messages (checklist part 26): the message, who reported it and why, and the
 * messages within an hour either side, so support can judge it in context.
 */
export default function AdminMessageReportsPage() {
  const t = useTranslations('pages.adminMessageReports');
  const tr = useTranslations('messages');
  const format = useFormatter();
  const { showToast } = useAdmin();
  const [rows, setRows] = useState<ReportRow[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const r = await authFetch(`${API}/api/messages/admin/reports`);
      if (!r.ok) throw await apiError(r);
      setRows(await r.json());
    } catch (e) {
      setError(errMsg(e));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const decide = async (id: string, action: 'remove' | 'dismiss') => {
    if (action === 'remove' && !confirm(t('removeConfirm'))) return;
    setBusy(id);
    try {
      const r = await authFetch(`${API}/api/messages/admin/reports/${id}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      if (!r.ok) throw await apiError(r);
      showToast(action === 'remove' ? t('removed') : t('dismissed'));
      await load();
    } catch (e) {
      showToast(errMsg(e), false);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div style={{ ...panel, padding: '1.25rem' }}>
      <h2 style={{ margin: '0 0 0.25rem', fontSize: '1.1rem' }}>{t('title')}</h2>
      <p style={{ margin: '0 0 1rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('intro')}</p>
      {error && <p role="alert" style={{ color: 'var(--error)' }}>{error}</p>}
      {!rows && !error && <Loader2 className="spin" size={20} aria-label={t('loading')} />}
      {rows && rows.length === 0 && <p style={{ color: 'var(--text-muted)' }}>{t('empty')}</p>}
      {rows && rows.length > 0 && (
        <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {rows.map((r) => (
            <li key={r.id} style={{ border: '1px solid var(--card-border)', borderRadius: 12, padding: '0.9rem 1rem' }}>
              <p style={{ margin: 0, fontSize: '0.85rem' }}>
                <strong>{tr(`reason.${r.reason}` as 'reason.other')}</strong>{' · '}
                {format.dateTime(new Date(r.created_at), { dateStyle: 'medium', timeStyle: 'short' })}
              </p>
              {r.details && <p style={{ margin: '0.25rem 0 0', fontSize: '0.85rem', whiteSpace: 'pre-wrap' }}>{t('reporterSaid', { details: r.details })}</p>}
              <ol aria-label={t('aroundIt')} style={{ listStyle: 'none', padding: 0, margin: '0.75rem 0', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                {r.context.map((m) => {
                  const reported = m.id === r.message.id;
                  const who = m.sender_id === r.reporter_id ? t('reporter') : t('reported');
                  return (
                    <li key={m.id} style={{
                      fontSize: '0.85rem', padding: '0.4rem 0.6rem', borderRadius: 8, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
                      border: reported ? '1px solid var(--error)' : '1px solid var(--card-border)',
                    }}>
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'block' }}>
                        {who} · {format.dateTime(new Date(m.created_at), { dateStyle: 'short', timeStyle: 'short' })}{reported ? ` · ${t('thisOne')}` : ''}
                      </span>
                      {m.body ?? <em>{tr('removed')}</em>}
                    </li>
                  );
                })}
              </ol>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button type="button" disabled={busy === r.id || r.message.body === null} onClick={() => decide(r.id, 'remove')} style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.3)', color: 'var(--error)', borderRadius: 10, padding: '0.4rem 0.9rem', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}>
                  {t('remove')}
                </button>
                <button type="button" className="btn-ghost" disabled={busy === r.id} onClick={() => decide(r.id, 'dismiss')} style={{ padding: '0.4rem 0.9rem', fontSize: '0.8rem', borderRadius: 10 }}>
                  {t('dismiss')}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
