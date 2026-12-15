'use client';

import React, { useRef, useState } from 'react';
import { authFetch } from '@/lib/auth';

const small: React.CSSProperties = {
  padding: '0.4rem 0.8rem',
  borderRadius: 6,
  background: 'rgba(255,255,255,0.06)',
  color: '#cbd5e1',
  border: '1px solid rgba(255,255,255,0.12)',
  cursor: 'pointer',
  fontSize: '0.8rem',
  fontWeight: 600,
};

/**
 * Imports a SCORM 1.2, SCORM 2004 or cmi5 zip into a lesson, or removes it. The lesson then plays
 * the package instead of its video or text.
 */
export default function PackageButton({
  lessonId,
  hasPackage,
  onChanged,
}: {
  lessonId: string;
  hasPackage: boolean;
  onChanged: (message: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function upload(file: File) {
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await authFetch(`/api/lessons/${lessonId}/package`, { method: 'POST', body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'The package could not be imported');
      onChanged(`Package imported: ${data.title ?? file.name}`);
    } catch (e) {
      onChanged(e instanceof Error ? e.message : 'The package could not be imported');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  async function remove() {
    if (!window.confirm('Remove the package from this lesson? Its files and saved attempts are deleted; lessons learners already completed stay completed.')) return;
    setBusy(true);
    try {
      const res = await authFetch(`/api/lessons/${lessonId}/package`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'The package could not be removed');
      onChanged('Package removed');
    } catch (e) {
      onChanged(e instanceof Error ? e.message : 'The package could not be removed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() => (hasPackage ? remove() : input.current?.click())}
        title={hasPackage ? 'Remove the SCORM or cmi5 package' : 'Import a SCORM 1.2, SCORM 2004 or cmi5 zip'}
        style={small}
      >
        {busy ? 'Working…' : hasPackage ? 'Remove package' : '＋ Package'}
      </button>
      <input
        ref={input}
        type="file"
        accept=".zip,application/zip"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) upload(f);
        }}
      />
    </>
  );
}
