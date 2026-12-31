'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { errMsg, useAdmin } from '@/components/admin/shared';
import { API, authFetch } from '@/lib/auth';

interface Blueprint {
  id: string;
  slug: string;
  title: string;
  stream: string;
  subject: string;
  duration_min: number;
  question_count: number;
  status: string;
  _count: { attempts: number };
}

async function call(path: string, method = 'GET', body?: unknown) {
  const res = await authFetch(`${API}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(typeof data?.message === 'string' ? data.message : Array.isArray(data?.message) ? data.message.join(', ') : `HTTP ${res.status}`);
  return data;
}

const cell: React.CSSProperties = { padding: '0.45rem 0.6rem', borderBottom: '1px solid var(--card-border)', textAlign: 'start' };

/** Mock exam blueprints (phase C, docs/EXAMS.md): import, publish, take back to draft. */
export default function AdminExamsPage() {
  const tr = useTranslations('pages.admin');
  const { showToast } = useAdmin();
  const [rows, setRows] = useState<Blueprint[]>([]);
  const [json, setJson] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setRows(await call('/exams/admin/blueprints')); } catch (e) { showToast(errMsg(e), false); }
  }, [showToast]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads this page's data from the API
  useEffect(() => { void load(); }, [load]);

  const doImport = async () => {
    let parsed: unknown;
    try { parsed = JSON.parse(json); } catch { showToast(tr('examsJsonInvalid'), false); return; }
    setBusy(true);
    try {
      const list = Array.isArray(parsed) ? parsed : (parsed as { blueprints?: unknown }).blueprints;
      const r = await call('/exams/admin/blueprints', 'PUT', { blueprints: list });
      showToast(tr('examsImported', { created: r.created, updated: r.updated }));
      setJson('');
      await load();
    } catch (e) { showToast(errMsg(e), false); } finally { setBusy(false); }
  };

  const setStatus = async (b: Blueprint, status: string) => {
    try {
      await call(`/exams/admin/blueprints/${b.id}/status`, 'PATCH', { status });
      await load();
    } catch (e) { showToast(errMsg(e), false); }
  };

  return (
    <div>
      <h1 style={{ fontSize: '1.4rem', fontWeight: 800, margin: '0 0 0.25rem' }}>{tr('examsTitle')}</h1>
      <p style={{ color: 'var(--text-secondary)', margin: '0 0 1rem' }}>{tr('examsIntro')}</p>
      <div style={{ overflowX: 'auto', background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 12, marginBottom: '1.25rem' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem' }}>
          <caption className="sr-only">{tr('examsTitle')}</caption>
          <thead>
            <tr>
              <th scope="col" style={cell}>{tr('examsExam')}</th>
              <th scope="col" style={cell}>{tr('examsShape')}</th>
              <th scope="col" style={cell}>{tr('examsSittings')}</th>
              <th scope="col" style={cell}>{tr('examsStatus')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.id}>
                <td style={cell}>{b.title}<br /><span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>{b.slug}</span></td>
                <td style={cell}>{tr('examsShapeValue', { questions: b.question_count, minutes: b.duration_min })}</td>
                <td style={cell}>{b._count.attempts}</td>
                <td style={cell}>
                  <label>
                    <span className="sr-only">{tr('examsStatus')}</span>
                    <select value={b.status} onChange={(e) => setStatus(b, e.target.value)}
                      style={{ background: 'var(--bg-surface)', color: 'var(--text-primary)', border: '1px solid var(--card-border)', borderRadius: 6, padding: '0.2rem 0.4rem' }}>
                      <option value="draft">{tr('examsDraft')}</option>
                      <option value="published">{tr('examsPublished')}</option>
                      <option value="archived">{tr('examsArchived')}</option>
                    </select>
                  </label>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 12, padding: '1rem' }}>
        <summary style={{ cursor: 'pointer', fontWeight: 700 }}>{tr('examsImportTitle')}</summary>
        <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{tr('examsImportHint')}</p>
        <label htmlFor="exams-json" className="sr-only">{tr('examsImportTitle')}</label>
        <textarea id="exams-json" value={json} onChange={(e) => setJson(e.target.value)} rows={8}
          style={{ width: '100%', fontFamily: 'monospace', fontSize: '0.82rem', background: 'var(--bg-surface)', color: 'var(--text-primary)', border: '1px solid var(--card-border)', borderRadius: 8, padding: '0.5rem' }} />
        <button type="button" className="btn-primary" disabled={busy || !json.trim()} onClick={doImport} style={{ marginTop: '0.5rem' }}>{tr('examsImport')}</button>
      </details>
    </div>
  );
}
