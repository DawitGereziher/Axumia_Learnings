'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Trash2 } from 'lucide-react';
import { authFetch } from '@/lib/auth';
import { type TextTrackSummary, trackDisplayName } from '@/components/media/textTracks';

const KINDS = ['captions', 'subtitles', 'descriptions', 'transcript'] as const;
type Kind = (typeof KINDS)[number];

/** What WCAG 1.2.1 and 1.2.2 ask of a lesson of this type, matching the server's publish check. */
export function mediaNeed(contentType: string): 'captions' | 'transcript' | null {
  if (contentType === 'video' || contentType === 'youtube') return 'captions';
  if (contentType === 'audio') return 'transcript';
  return null;
}

function meetsNeed(contentType: string, tracks: TextTrackSummary[]): boolean {
  const need = mediaNeed(contentType);
  const kinds = tracks.map((t) => t.kind);
  if (need === 'captions') return kinds.includes('captions');
  if (need === 'transcript') return kinds.includes('transcript') || kinds.includes('captions');
  return true;
}

const field: React.CSSProperties = {
  width: '100%',
  padding: '0.5rem 0.65rem',
  borderRadius: 8,
  background: 'var(--bg-secondary)',
  border: '1px solid var(--card-border)',
  color: 'var(--text-primary)',
  fontSize: '0.85rem',
};

/**
 * Captions, subtitles, audio descriptions and transcripts for one lesson (phase 6, X-01 and X-02).
 * Captions take a WebVTT or SubRip file; a transcript takes a text file or pasted text.
 */
export default function LessonTracksEditor({
  lessonId,
  contentType,
  onChanged,
}: {
  lessonId: string;
  contentType: string;
  onChanged?: () => void;
}) {
  const t = useTranslations('ui.instructorLessonTracks');
  const ta = useTranslations('a11y');
  const locale = useLocale();
  const uid = useId();
  const [tracks, setTracks] = useState<TextTrackSummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [kind, setKind] = useState<Kind>(mediaNeed(contentType) === 'transcript' ? 'transcript' : 'captions');
  const [language, setLanguage] = useState(locale);
  const [label, setLabel] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const base = `/api/courses/lessons/${encodeURIComponent(lessonId)}/tracks`;

  const load = useCallback(async () => {
    try {
      const res = await authFetch(base);
      const data = res.ok ? await res.json() : [];
      setTracks(Array.isArray(data) ? data : []);
    } catch {
      setTracks([]);
    } finally {
      setLoaded(true);
    }
  }, [base]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!file && !(kind === 'transcript' && text.trim())) {
      setError(kind === 'transcript' ? t('chooseFileOrPaste') : t('chooseFile'));
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.append('kind', kind);
      form.append('language', language.trim());
      if (label.trim()) form.append('label', label.trim());
      form.append('is_default', String(isDefault));
      if (file) form.append('file', file);
      else form.append('text', text);
      const res = await authFetch(base, { method: 'POST', body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data?.message === 'string' ? data.message : t('saveFailed'));
      setFile(null);
      setText('');
      setLabel('');
      setNotice(t('saved'));
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('saveFailed'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (track: TextTrackSummary) => {
    if (!confirm(t('confirmRemove', { name: trackDisplayName(track, locale) }))) return;
    setError('');
    setNotice('');
    const res = await authFetch(`${base}/${encodeURIComponent(track.id)}`, { method: 'DELETE' });
    if (!res.ok) {
      setError(t('removeFailed'));
      return;
    }
    await load();
    onChanged?.();
  };

  const need = mediaNeed(contentType);
  const ok = meetsNeed(contentType, tracks);

  return (
    <section aria-labelledby={`${uid}-h`} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      <h4 id={`${uid}-h`} style={{ margin: 0, fontSize: '0.85rem', color: 'var(--info)' }}>
        {t('heading')}
      </h4>

      {need && loaded && (
        <p role="status" style={{ margin: 0, fontSize: '0.8rem', color: ok ? 'var(--success)' : 'var(--warning)' }}>
          {ok ? t('needMet') : need === 'captions' ? t('needCaptions') : t('needTranscript')}
        </p>
      )}

      {tracks.length > 0 && (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
          {tracks.map((track) => (
            <li
              key={track.id}
              style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: '0.82rem', color: 'var(--text-secondary)' }}
            >
              <span style={{ flex: 1 }}>
                <strong style={{ color: 'var(--text-primary)' }}>{trackDisplayName(track, locale)}</strong>{' '}
                {t('trackMeta', { kind: track.kind, cues: track.cue_count, isDefault: String(track.is_default) })}
              </span>
              <button
                type="button"
                onClick={() => remove(track)}
                aria-label={t('removeTrack', { name: trackDisplayName(track, locale) })}
                style={{ background: 'none', border: 'none', color: 'var(--error)', cursor: 'pointer', padding: 4 }}
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={save} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.6rem' }}>
        <div>
          <label htmlFor={`${uid}-kind`} style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{t('kind')}</label>
          <select id={`${uid}-kind`} value={kind} onChange={(e) => setKind(e.target.value as Kind)} style={field}>
            {KINDS.map((k) => (
              <option key={k} value={k}>{t('kindName', { kind: k })}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${uid}-lang`} style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{t('language')}</label>
          <input
            id={`${uid}-lang`}
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            list={`${uid}-langs`}
            required
            pattern="[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*"
            aria-describedby={`${uid}-lang-hint`}
            style={field}
          />
          <datalist id={`${uid}-langs`}>
            {['en', 'am', 'ti', 'om', 'ar', 'fr', 'de', 'es'].map((code) => (
              <option key={code} value={code}>{trackDisplayName({ language: code, label: null } as TextTrackSummary, locale)}</option>
            ))}
          </datalist>
          <span id={`${uid}-lang-hint`} style={{ fontSize: '0.7rem', color: 'var(--text-muted, #94a3b8)' }}>{t('languageHint')}</span>
        </div>
        <div>
          <label htmlFor={`${uid}-label`} style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{t('label')}</label>
          <input id={`${uid}-label`} value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} style={field} />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label htmlFor={`${uid}-file`} style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
            {kind === 'transcript' ? t('transcriptFile') : t('captionFile')}
          </label>
          <input
            id={`${uid}-file`}
            type="file"
            accept={kind === 'transcript' ? '.txt,.vtt,.srt,text/plain,text/vtt' : '.vtt,.srt,text/vtt'}
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            style={{ ...field, padding: '0.35rem' }}
          />
        </div>
        {kind === 'transcript' && !file && (
          <div style={{ gridColumn: '1 / -1' }}>
            <label htmlFor={`${uid}-text`} style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{t('pasteTranscript')}</label>
            <textarea id={`${uid}-text`} value={text} onChange={(e) => setText(e.target.value)} rows={5} style={{ ...field, resize: 'vertical' }} />
          </div>
        )}
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
          <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} />
          {t('isDefault')}
        </label>
        <div style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <button type="submit" className="btn-primary" disabled={busy} style={{ padding: '0.45rem 1rem', fontSize: '0.82rem' }}>
            {busy ? ta('loading') : t('save')}
          </button>
          <span role="status" aria-live="polite" style={{ fontSize: '0.8rem', color: 'var(--success)' }}>{notice}</span>
        </div>
        {error && (
          <p role="alert" style={{ gridColumn: '1 / -1', margin: 0, fontSize: '0.8rem', color: 'var(--error)' }}>{error}</p>
        )}
      </form>
    </section>
  );
}
