'use client';

import React, { useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { authFetch } from '@/lib/auth';
import { responseError } from '@/lib/http';

/** Video types the storage service accepts in the private "video" folder. */
export const VIDEO_UPLOAD_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];

interface Props {
  /** Key of the video already on the lesson, if any */
  currentKey?: string | null;
  /** Called with the storage key once the file is uploaded; the lesson's video_key is set to it */
  onUploaded: (key: string) => void;
  /** Called with '' when the instructor removes the chosen video */
  onCleared?: () => void;
}

/**
 * Uploads a lesson video straight to private storage (I-05):
 * POST /api/storage/upload-url { bucket: 'private', folder: 'video', contentType, fileName },
 * then PUT the file to the returned URL. The returned key becomes the lesson's video_key.
 */
export default function VideoUploader({ currentKey, onUploaded, onCleared }: Props) {
  const t = useTranslations('ui.videoUploader');
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [fileName, setFileName] = useState('');

  const putWithProgress = (url: string, file: File) =>
    new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', url);
      xhr.setRequestHeader('Content-Type', file.type);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) setProgress(Math.round((e.loaded / e.total) * 100));
      };
      xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(String(xhr.status))));
      xhr.onerror = () => reject(new Error('network'));
      xhr.send(file);
    });

  const handleFile = async (file: File) => {
    setError('');
    if (!VIDEO_UPLOAD_TYPES.includes(file.type)) {
      setError(t('wrongType'));
      return;
    }
    setBusy(true);
    setProgress(0);
    try {
      const res = await authFetch('/api/storage/upload-url', {
        method: 'POST',
        body: JSON.stringify({ bucket: 'private', folder: 'video', contentType: file.type, fileName: file.name }),
      });
      if (!res.ok) {
        setError(await responseError(res, t('urlFailed')));
        return;
      }
      const data: { uploadUrl?: string; key?: string } = await res.json();
      if (!data.uploadUrl || !data.key) {
        setError(t('urlFailed'));
        return;
      }
      await putWithProgress(data.uploadUrl, file);
      setFileName(file.name);
      onUploaded(data.key);
    } catch {
      setError(t('uploadFailed'));
    } finally {
      setBusy(false);
      setProgress(null);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const shown = fileName || (currentKey ? currentKey.split('/').pop() : '');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
      <label htmlFor={inputId} style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', display: 'block' }}>{t('label')}</label>
      {shown && !busy ? (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '0.6rem 0.8rem', background: 'rgba(99,102,241,0.1)', borderRadius: 8 }}>
          <span style={{ fontSize: '0.82rem', color: 'var(--info)', fontWeight: 600, overflowWrap: 'anywhere' }}>{t('uploaded', { name: shown })}</span>
          <button
            type="button"
            className="btn-ghost"
            style={{ fontSize: '0.78rem', padding: '0.3rem 0.7rem' }}
            onClick={() => inputRef.current?.click()}
          >
            {t('replace')}
          </button>
          {onCleared && (
            <button
              type="button"
              aria-label={t('remove')}
              onClick={() => { setFileName(''); onCleared(); }}
              style={{ background: 'none', border: 'none', color: 'var(--error)', cursor: 'pointer' }}
            >
              ✕
            </button>
          )}
        </div>
      ) : null}
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={VIDEO_UPLOAD_TYPES.join(',')}
        disabled={busy}
        className="input-field"
        style={shown && !busy ? { position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' } : undefined}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFile(file);
        }}
        aria-describedby={`${inputId}-hint`}
      />
      <p id={`${inputId}-hint`} style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0 }}>{t('hint')}</p>
      {busy && (
        <p role="status" style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: 0 }}>
          {t('uploading', { pct: progress ?? 0 })}
        </p>
      )}
      {error && <p role="alert" style={{ fontSize: '0.8rem', color: 'var(--error)', margin: 0 }}>{error}</p>}
    </div>
  );
}
