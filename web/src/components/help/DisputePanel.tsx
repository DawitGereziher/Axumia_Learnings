'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations, useFormatter } from 'next-intl';
import { FileText, Paperclip, Upload } from 'lucide-react';
import { authFetch } from '@/lib/auth';
import { responseError } from '@/lib/http';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';
const ACCEPT = 'image/png,image/jpeg,image/webp,application/pdf';
const MAX_BYTES = 10 * 1024 * 1024;

interface Evidence {
  id: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  note: string | null;
  created_at: string;
  from: 'student' | 'helper';
  url: string | null;
}

interface Dispute {
  viewer: 'student' | 'helper' | 'admin';
  status: string;
  dispute_reason: string | null;
  disputed_at: string | null;
  helper_response: string | null;
  resolution_note: string | null;
  resolved_at: string | null;
  evidence: Evidence[];
}

/**
 * A disputed help session as both sides see it: what the student said, the helper's answer,
 * the files each side added, and support's decision once there is one (part 25).
 */
export default function DisputePanel({ sessionId }: { sessionId: string }) {
  const t = useTranslations('helpDispute');
  const format = useFormatter();
  const [data, setData] = useState<Dispute | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [response, setResponse] = useState('');
  const [note, setNote] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await authFetch(`${API}/api/help-requests/sessions/${sessionId}/dispute`);
      if (!res.ok) throw new Error(await responseError(res, t('loadFailed')));
      const d: Dispute = await res.json();
      setData(d);
      setResponse(d.helper_response ?? '');
    } catch (e) {
      setError((e instanceof Error && e.message) || t('loadFailed'));
    }
  }, [sessionId, t]);

  useEffect(() => {
    load();
  }, [load]);

  const open = data && data.status === 'disputed' && !data.resolved_at;

  const saveResponse = async () => {
    if (!response.trim()) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`${API}/api/help-requests/sessions/${sessionId}/dispute/response`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: response.trim() }),
      });
      if (!res.ok) throw new Error(await responseError(res, t('saveFailed')));
      setNotice(t('responseSaved'));
      await load();
    } catch (e) {
      setError((e instanceof Error && e.message) || t('saveFailed'));
    } finally {
      setBusy(false);
    }
  };

  const upload = async (file: File) => {
    setError('');
    setNotice('');
    if (file.size > MAX_BYTES) {
      setError(t('fileTooLarge'));
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', file);
      if (note.trim()) form.append('note', note.trim());
      const res = await authFetch(`${API}/api/help-requests/sessions/${sessionId}/dispute/evidence`, {
        method: 'POST',
        body: form,
      });
      if (!res.ok) throw new Error(await responseError(res, t('uploadFailed')));
      setNote('');
      setNotice(t('uploaded', { name: file.name }));
      await load();
    } catch (e) {
      setError((e instanceof Error && e.message) || t('uploadFailed'));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const box: React.CSSProperties = {
    marginTop: '0.75rem',
    padding: '0.85rem 1rem',
    borderRadius: 12,
    border: '1px solid var(--border)',
    background: 'var(--surface-1, transparent)',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.6rem',
    fontSize: '0.85rem',
  };
  const label: React.CSSProperties = { fontWeight: 700, fontSize: '0.78rem', color: 'var(--text-muted)', margin: 0 };

  if (error && !data) return <p role="alert" style={{ color: 'var(--error)', fontSize: '0.85rem' }}>{error}</p>;
  if (!data) return null;

  return (
    <section aria-label={t('title')} style={box}>
      <p style={{ margin: 0, fontWeight: 700 }}>{data.resolved_at ? t('decidedTitle') : t('title')}</p>

      {data.resolved_at && (
        <p style={{ margin: 0, lineHeight: 1.5 }}>
          {data.resolution_note
            ? t('decidedWithNote', { note: data.resolution_note })
            : t('decided')}
        </p>
      )}

      <div>
        <p style={label}>{t('studentSaid')}</p>
        <p style={{ margin: 0, whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{data.dispute_reason || t('noReason')}</p>
      </div>

      <div>
        <p style={label}>{t('helperSaid')}</p>
        {data.viewer === 'helper' && open ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <textarea
              value={response}
              onChange={(e) => setResponse(e.target.value)}
              maxLength={2000}
              rows={3}
              placeholder={t('responsePlaceholder')}
              aria-label={t('helperSaid')}
              style={{ width: '100%', borderRadius: 8, border: '1px solid var(--border)', padding: '0.5rem', background: 'transparent', color: 'inherit', font: 'inherit' }}
            />
            <button type="button" className="btn-primary" disabled={busy || !response.trim()} onClick={saveResponse} style={{ alignSelf: 'flex-start', padding: '0.4rem 0.9rem', fontSize: '0.8rem' }}>
              {t('saveResponse')}
            </button>
          </div>
        ) : (
          <p style={{ margin: 0, whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{data.helper_response || t('noResponse')}</p>
        )}
      </div>

      <div>
        <p style={label}>{t('evidence')}</p>
        {data.evidence.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>{t('noEvidence')}</p>
        ) : (
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
            {data.evidence.map((e) => (
              <li key={e.id} style={{ display: 'flex', gap: '0.4rem', alignItems: 'baseline', flexWrap: 'wrap' }}>
                <FileText size={13} aria-hidden />
                {e.url ? (
                  <a href={e.url} target="_blank" rel="noopener noreferrer">{e.filename}</a>
                ) : (
                  <span>{e.filename}</span>
                )}
                <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>
                  {t(e.from === 'student' ? 'fromStudent' : 'fromHelper')} ·{' '}
                  {format.dateTime(new Date(e.created_at), { dateStyle: 'medium', timeStyle: 'short' })}
                </span>
                {e.note && <span style={{ width: '100%', color: 'var(--text-secondary, inherit)' }}>{e.note}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>

      {open && data.viewer !== 'admin' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            placeholder={t('notePlaceholder')}
            aria-label={t('notePlaceholder')}
            style={{ borderRadius: 8, border: '1px solid var(--border)', padding: '0.4rem 0.5rem', background: 'transparent', color: 'inherit', font: 'inherit' }}
          />
          <input
            ref={fileRef}
            type="file"
            accept={ACCEPT}
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) upload(f);
            }}
          />
          <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.4rem 0.9rem', fontSize: '0.8rem', borderRadius: 10, border: '1px solid var(--border)', background: 'transparent', color: 'inherit', cursor: busy ? 'not-allowed' : 'pointer' }}>
            {busy ? <Paperclip size={13} aria-hidden /> : <Upload size={13} aria-hidden />} {t('addFile')}
          </button>
          <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('fileHint')}</p>
        </div>
      )}

      {notice && <p role="status" style={{ margin: 0, color: 'var(--success, inherit)' }}>{notice}</p>}
      {error && <p role="alert" style={{ margin: 0, color: 'var(--error)' }}>{error}</p>}
    </section>
  );
}
