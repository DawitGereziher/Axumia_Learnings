'use client';

import React, { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';
import { authFetch } from '@/lib/auth';
import { responseError } from '@/lib/http';
import MaterialUploader from '@/components/instructor/MaterialUploader';
import VideoUploader from '@/components/instructor/VideoUploader';
import { API_CONTENT_TYPE, type LessonKind } from '@/components/instructor/LessonEditForm';
import { field, hint, label } from './styles';

const KINDS: LessonKind[] = ['youtube', 'video', 'reading', 'pdf', 'link', 'embedded'];

interface Props {
  courseId: string;
  sectionId: string | null;
  /** A lesson added to a live course starts hidden. */
  courseIsLive: boolean;
  onAdded: (message: string) => void;
  onCancel: () => void;
}

/** Adds one lesson at the end of a section (POST /api/courses/:id/lessons). */
export default function AddLessonForm({ courseId, sectionId, courseIsLive, onAdded, onCancel }: Props) {
  const t = useTranslations('courseEditor.addLesson');
  const tk = useTranslations('courseEditor.kinds');
  const id = useId();
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<LessonKind>('youtube');
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [videoKey, setVideoKey] = useState('');
  const [embed, setEmbed] = useState('');
  const [mins, setMins] = useState('');
  const [secs, setSecs] = useState('');
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError('');
    if (!title.trim()) { setError(t('titleRequired')); return; }
    const body: Record<string, unknown> = {
      title: title.trim(),
      content_type: API_CONTENT_TYPE[kind],
      is_free_preview: preview,
      requires_progress: kind === 'youtube' || kind === 'video',
    };
    if (sectionId) body.section_id = sectionId;
    const duration = (parseInt(mins || '0', 10) || 0) * 60 + (parseInt(secs || '0', 10) || 0);
    if (duration > 0) body.duration_s = duration;
    if (kind === 'reading') {
      if (!text.trim()) { setError(t('needText')); return; }
      body.description = text.trim();
    } else if (text.trim()) {
      body.description = text.trim();
    }
    if (kind === 'youtube') { if (!url.trim()) { setError(t('needYoutube')); return; } body.youtube_url = url.trim(); }
    if (kind === 'video') { if (!videoKey) { setError(t('needVideo')); return; } body.video_key = videoKey; }
    if (kind === 'pdf') { if (!url) { setError(t('needPdf')); return; } body.external_url = url; }
    if (kind === 'link') {
      if (!/^https?:\/\//i.test(url.trim())) { setError(t('needLink')); return; }
      body.external_url = url.trim();
    }
    if (kind === 'embedded') { if (!embed.trim()) { setError(t('needEmbed')); return; } body.embed_code = embed.trim(); }

    setSaving(true);
    try {
      const res = await authFetch(`/api/courses/${courseId}/lessons`, { method: 'POST', body: JSON.stringify(body) });
      if (!res.ok) { setError(await responseError(res, t('failed'))); return; }
      onAdded(courseIsLive ? t('addedHidden', { title: title.trim() }) : t('added', { title: title.trim() }));
    } catch {
      setError(t('failed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate aria-label={t('formLabel')}
      style={{ border: '1px dashed var(--card-border)', borderRadius: 10, padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.85rem', background: 'var(--bg-primary)' }}>
      {error && <p role="alert" style={{ color: '#b91c1c', fontWeight: 600, margin: 0 }}>{error}</p>}
      {courseIsLive && <p style={{ ...hint, marginTop: 0 }}>{t('liveNote')}</p>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.85rem' }}>
        <div>
          <label htmlFor={`${id}-title`} style={label}>{t('title')}</label>
          <input id={`${id}-title`} className="input-field" style={field} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} required />
        </div>
        <div>
          <label htmlFor={`${id}-kind`} style={label}>{t('kind')}</label>
          <select id={`${id}-kind`} className="input-field" style={field} value={kind}
            onChange={(e) => { setKind(e.target.value as LessonKind); setUrl(''); setVideoKey(''); setEmbed(''); }}>
            {KINDS.map((k) => <option key={k} value={k}>{tk(k)}</option>)}
          </select>
        </div>
      </div>

      {kind === 'youtube' && (
        <div>
          <label htmlFor={`${id}-yt`} style={label}>{t('youtubeUrl')}</label>
          <input id={`${id}-yt`} className="input-field" style={field} inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} aria-describedby={`${id}-yt-hint`} />
          <p id={`${id}-yt-hint`} style={hint}>{t('youtubeHint')}</p>
        </div>
      )}
      {kind === 'video' && <VideoUploader currentKey={videoKey || null} onUploaded={setVideoKey} onCleared={() => setVideoKey('')} />}
      {kind === 'pdf' && (
        url
          ? <p style={{ margin: 0, color: 'var(--text-primary)' }}>{t('pdfChosen', { name: url.split('/').pop() ?? '' })}{' '}
              <button type="button" className="btn-ghost" onClick={() => setUrl('')} style={{ fontSize: '0.82rem' }}>{t('change')}</button></p>
          : <MaterialUploader label={t('uploadPdf')} allowedExtensions={['.pdf']} onUploaded={(m) => setUrl(m.file_url)} />
      )}
      {kind === 'link' && (
        <div>
          <label htmlFor={`${id}-link`} style={label}>{t('linkUrl')}</label>
          <input id={`${id}-link`} className="input-field" style={field} inputMode="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} />
        </div>
      )}
      {kind === 'embedded' && (
        <div>
          <label htmlFor={`${id}-embed`} style={label}>{t('embedCode')}</label>
          <textarea id={`${id}-embed`} className="input-field" style={{ ...field, fontFamily: 'monospace' }} rows={3} value={embed} onChange={(e) => setEmbed(e.target.value)} />
        </div>
      )}

      <div>
        <label htmlFor={`${id}-text`} style={label}>{kind === 'reading' ? t('readingText') : t('description')}</label>
        <textarea id={`${id}-text`} className="input-field" style={{ ...field, resize: 'vertical' }} rows={kind === 'reading' ? 8 : 2} value={text} onChange={(e) => setText(e.target.value)} />
      </div>

      {(kind === 'youtube' || kind === 'video') && (
        <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
          <legend style={label}>{t('duration')}</legend>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <label htmlFor={`${id}-min`} className="sr-only">{t('minutes')}</label>
            <input id={`${id}-min`} type="number" min={0} inputMode="numeric" className="input-field" style={{ width: 90 }} value={mins} onChange={(e) => setMins(e.target.value)} />
            <span aria-hidden="true" style={{ color: 'var(--text-secondary)' }}>{t('minutesShort')}</span>
            <label htmlFor={`${id}-sec`} className="sr-only">{t('seconds')}</label>
            <input id={`${id}-sec`} type="number" min={0} max={59} inputMode="numeric" className="input-field" style={{ width: 90 }} value={secs} onChange={(e) => setSecs(e.target.value)} />
            <span aria-hidden="true" style={{ color: 'var(--text-secondary)' }}>{t('secondsShort')}</span>
          </div>
          <p style={hint}>{t('durationHint')}</p>
        </fieldset>
      )}

      <label style={{ display: 'flex', gap: 8, alignItems: 'center', color: 'var(--text-primary)', fontSize: '0.9rem' }}>
        <input type="checkbox" checked={preview} onChange={(e) => setPreview(e.target.checked)} /> {t('freePreview')}
      </label>

      <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
        <button type="submit" className="btn-primary" disabled={saving} aria-busy={saving} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          {saving && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          {saving ? t('adding') : t('add')}
        </button>
        <button type="button" className="btn-ghost" onClick={onCancel}>{t('cancel')}</button>
      </div>
    </form>
  );
}
