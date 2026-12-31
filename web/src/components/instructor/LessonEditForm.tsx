'use client';

import React, { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { authFetch } from '@/lib/auth';
import { responseError } from '@/lib/http';
import VideoUploader from './VideoUploader';

/** Content kinds the editor offers, and the API's content_type for each (I-03: the API calls a link "link"). */
export type LessonKind = 'youtube' | 'video' | 'reading' | 'pdf' | 'link' | 'embedded';
export const API_CONTENT_TYPE: Record<LessonKind, string> = {
  youtube: 'youtube', video: 'video', reading: 'text', pdf: 'pdf', link: 'link', embedded: 'embedded',
};

export function kindOf(contentType: string | null | undefined): LessonKind | null {
  switch (contentType) {
    case 'youtube': return 'youtube';
    case 'video': return 'video';
    case 'text': return 'reading';
    case 'pdf': return 'pdf';
    case 'link': return 'link';
    case 'embedded': return 'embedded';
    default: return null;
  }
}

export interface EditableLesson {
  id: string;
  title: string;
  description?: string | null;
  content_type?: string | null;
  external_url?: string | null;
  video_key?: string | null;
  /** Preparing the uploaded video for streaming (part 17): queued, processing, ready or failed */
  transcode_status?: string | null;
  embed_code?: string | null;
  is_free_preview?: boolean;
  duration_s?: number | null;
  section_id?: string | null;
}

interface Props {
  lesson: EditableLesson;
  sections: { id: string; title: string }[];
  onSaved: (message: string) => void;
  onCancel: () => void;
}

/** Edit form for one lesson (I-02): PATCH /api/courses/lessons/:lessonId. */
export default function LessonEditForm({ lesson, sections, onSaved, onCancel }: Props) {
  const t = useTranslations('ui.lessonEditForm');
  const id = useId();
  const initialKind = kindOf(lesson.content_type);
  const [title, setTitle] = useState(lesson.title || '');
  const [description, setDescription] = useState(lesson.description || '');
  const [kind, setKind] = useState<LessonKind | null>(initialKind);
  const [url, setUrl] = useState(lesson.external_url || '');
  const [videoKey, setVideoKey] = useState(lesson.video_key || '');
  const [embed, setEmbed] = useState(lesson.embed_code || '');
  const [preview, setPreview] = useState(Boolean(lesson.is_free_preview));
  const [mins, setMins] = useState(lesson.duration_s ? String(Math.floor(lesson.duration_s / 60)) : '');
  const [secs, setSecs] = useState(lesson.duration_s ? String(lesson.duration_s % 60) : '');
  const [sectionId, setSectionId] = useState(lesson.section_id || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const body: Record<string, unknown> = {
      title: title.trim(),
      description: description.trim(),
      is_free_preview: preview,
    };
    const duration = (parseInt(mins || '0', 10) || 0) * 60 + (parseInt(secs || '0', 10) || 0);
    if (duration > 0 || lesson.duration_s) body.duration_s = duration;
    if (sectionId) body.section_id = sectionId;
    if (kind) {
      body.content_type = API_CONTENT_TYPE[kind];
      if (kind === 'youtube') {
        if (!url.trim()) { setError(t('needUrl')); return; }
        body.youtube_url = url.trim();
      } else if (kind === 'video') {
        if (!videoKey) { setError(t('needVideo')); return; }
        body.video_key = videoKey;
      } else if (kind === 'pdf' || kind === 'link') {
        if (!url.trim()) { setError(t('needUrl')); return; }
        body.external_url = url.trim();
      } else if (kind === 'embedded') {
        if (!embed.trim()) { setError(t('needEmbed')); return; }
        body.embed_code = embed.trim();
      }
      body.requires_progress = kind === 'youtube' || kind === 'video';
    }
    setSaving(true);
    try {
      const res = await authFetch(`/api/courses/lessons/${lesson.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      if (!res.ok) {
        setError(await responseError(res, t('saveFailed')));
        return;
      }
      onSaved(t('saved'));
    } catch {
      setError(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const label: React.CSSProperties = { fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: 4, display: 'block' };

  return (
    <form onSubmit={save} aria-label={t('formLabel', { title: lesson.title })} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', paddingTop: '0.75rem', borderTop: '1px solid var(--card-border)' }}>
      <div>
        <label htmlFor={`${id}-title`} style={label}>{t('title')}</label>
        <input id={`${id}-title`} className="input-field" required value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div>
        <label htmlFor={`${id}-desc`} style={label}>{kind === 'reading' ? t('text') : t('description')}</label>
        <textarea id={`${id}-desc`} className="input-field" rows={kind === 'reading' ? 6 : 2} value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      {initialKind ? (
        <div>
          <label htmlFor={`${id}-type`} style={label}>{t('type')}</label>
          <select id={`${id}-type`} className="input-field" value={kind ?? ''} onChange={(e) => setKind(e.target.value as LessonKind)}>
            <option value="youtube">{t('kind.youtube')}</option>
            <option value="video">{t('kind.video')}</option>
            <option value="reading">{t('kind.reading')}</option>
            <option value="pdf">{t('kind.pdf')}</option>
            <option value="link">{t('kind.link')}</option>
            <option value="embedded">{t('kind.embedded')}</option>
          </select>
        </div>
      ) : (
        <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: 0 }}>{t('typeFixed', { type: lesson.content_type ?? '' })}</p>
      )}
      {(kind === 'youtube' || kind === 'pdf' || kind === 'link') && (
        <div>
          <label htmlFor={`${id}-url`} style={label}>{kind === 'youtube' ? t('youtubeUrl') : t('url')}</label>
          <input id={`${id}-url`} className="input-field" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
        </div>
      )}
      {kind === 'video' && (
        <>
          <VideoUploader currentKey={videoKey} onUploaded={setVideoKey} />
          {videoKey && videoKey === lesson.video_key && lesson.transcode_status && (
            <p role="status" style={{ fontSize: 13, margin: 0, color: lesson.transcode_status === 'failed' ? 'var(--error)' : 'var(--text-secondary)' }}>
              {t(`transcode.${lesson.transcode_status === 'queued' || lesson.transcode_status === 'processing' || lesson.transcode_status === 'failed' ? lesson.transcode_status : 'ready'}`)}
            </p>
          )}
        </>
      )}
      {kind === 'embedded' && (
        <div>
          <label htmlFor={`${id}-embed`} style={label}>{t('embed')}</label>
          <textarea id={`${id}-embed`} className="input-field" rows={3} value={embed} onChange={(e) => setEmbed(e.target.value)} />
        </div>
      )}
      {sections.length > 0 && (
        <div>
          <label htmlFor={`${id}-section`} style={label}>{t('section')}</label>
          <select id={`${id}-section`} className="input-field" value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
            <option value="">{t('noSection')}</option>
            {sections.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
        <div>
          <label htmlFor={`${id}-min`} style={label}>{t('minutes')}</label>
          <input id={`${id}-min`} className="input-field" type="number" min="0" value={mins} onChange={(e) => setMins(e.target.value)} />
        </div>
        <div>
          <label htmlFor={`${id}-sec`} style={label}>{t('seconds')}</label>
          <input id={`${id}-sec`} className="input-field" type="number" min="0" max="59" value={secs} onChange={(e) => setSecs(e.target.value)} />
        </div>
      </div>
      <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', color: 'var(--text-secondary)', cursor: 'pointer' }}>
        <input type="checkbox" checked={preview} onChange={(e) => setPreview(e.target.checked)} />
        {t('freePreview')}
      </label>
      {error && <p role="alert" style={{ color: 'var(--error)', fontSize: '0.85rem', margin: 0 }}>{error}</p>}
      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <button type="submit" className="btn-primary" disabled={saving} style={{ fontSize: '0.85rem' }}>
          {saving ? t('saving') : t('save')}
        </button>
        <button type="button" className="btn-ghost" onClick={onCancel} style={{ fontSize: '0.85rem' }}>{t('cancel')}</button>
      </div>
    </form>
  );
}
