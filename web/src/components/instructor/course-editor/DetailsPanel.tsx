'use client';

import React, { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';
import AvatarUploader from '@/components/settings/AvatarUploader';
import { authFetch } from '@/lib/auth';
import { responseError } from '@/lib/http';
import { COURSE_LANGUAGES, COURSE_LEVELS, EditorCourse, lines, tagList } from './types';
import { field, hint, label, panel, panelTitle } from './styles';

interface Props {
  course: EditorCourse;
  categories: { id: string; name: string }[];
  onSaved: (message: string) => void;
  onError: (message: string) => void;
}

/** Everything the course page says about the course (docs/COURSE_FLOW.md §3, Details). */
export default function DetailsPanel({ course, categories, onSaved, onError }: Props) {
  const t = useTranslations('courseEditor.details');
  const tl = useTranslations('courseEditor.labels');
  const [title, setTitle] = useState(course.title ?? '');
  const [description, setDescription] = useState(course.description ?? '');
  const [categoryId, setCategoryId] = useState(course.category_id ?? '');
  const [level, setLevel] = useState(course.level && (COURSE_LEVELS as readonly string[]).includes(course.level) ? course.level : 'beginner');
  const [language, setLanguage] = useState(course.language && (COURSE_LANGUAGES as readonly string[]).includes(course.language) ? course.language : 'am');
  const [tags, setTags] = useState((course.tags ?? []).join(', '));
  const [objectives, setObjectives] = useState((course.learning_objectives ?? []).join('\n'));
  const [prerequisites, setPrerequisites] = useState((course.prerequisites ?? []).join('\n'));
  const [hours, setHours] = useState(course.estimated_hours ? String(course.estimated_hours) : '');
  const [thumbnail, setThumbnail] = useState<{ key: string | null; url: string | null }>({
    key: course.thumbnail ?? null,
    url: course.thumbnail_url ?? course.thumbnail ?? null,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) { setError(t('titleRequired')); return; }
    setError('');
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        title: title.trim(),
        description: description.trim(),
        category_id: categoryId || null,
        level,
        language,
        tags: tagList(tags),
        learning_objectives: lines(objectives),
        prerequisites: lines(prerequisites),
      };
      body.estimated_hours = hours.trim() ? Math.round(Number(hours)) : null;
      if (thumbnail.key && thumbnail.key !== course.thumbnail) {
        body.thumbnail = thumbnail.key;
        if (thumbnail.url && /^https:\/\//.test(thumbnail.url)) body.thumbnail_url = thumbnail.url;
      }
      const res = await authFetch(`/api/courses/${course.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      if (!res.ok) {
        const msg = await responseError(res, t('saveFailed'));
        setError(msg);
        onError(msg);
        return;
      }
      onSaved(t('saved'));
    } catch {
      setError(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const descLength = description.trim().length;

  return (
    <form onSubmit={save} style={panel} aria-labelledby="details-heading" noValidate>
      <h2 id="details-heading" style={panelTitle}>{t('heading')}</h2>
      <p style={{ ...hint, marginTop: '-0.5rem' }}>{t('intro')}</p>
      {error && <p role="alert" style={{ color: '#b91c1c', fontWeight: 600, margin: 0 }}>{error}</p>}

      <div>
        <label htmlFor="d-title" style={label}>{tl('title')}</label>
        <input id="d-title" className="input-field" style={field} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} required />
      </div>

      <div>
        <label htmlFor="d-description" style={label}>{tl('description')}</label>
        <textarea id="d-description" className="input-field" style={{ ...field, resize: 'vertical' }} rows={7} maxLength={10000}
          value={description} onChange={(e) => setDescription(e.target.value)} aria-describedby="d-description-hint" />
        <p id="d-description-hint" style={hint}>
          {descLength < 100 ? t('descriptionShort', { count: descLength }) : t('descriptionCount', { count: descLength })}
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem' }}>
        <div>
          <label htmlFor="d-category" style={label}>{tl('category')}</label>
          <select id="d-category" className="input-field" style={field} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">{tl('noCategory')}</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="d-level" style={label}>{tl('level')}</label>
          <select id="d-level" className="input-field" style={field} value={level} onChange={(e) => setLevel(e.target.value)}>
            {COURSE_LEVELS.map((l) => <option key={l} value={l}>{tl(`levels.${l}`)}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="d-language" style={label}>{tl('language')}</label>
          <select id="d-language" className="input-field" style={field} value={language} onChange={(e) => setLanguage(e.target.value)}>
            {COURSE_LANGUAGES.map((l) => <option key={l} value={l}>{tl(`languages.${l}`)}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="d-hours" style={label}>{tl('hours')}</label>
          <input id="d-hours" type="number" min={0} max={1000} step={1} inputMode="numeric" className="input-field" style={field}
            value={hours} onChange={(e) => setHours(e.target.value)} />
        </div>
      </div>

      <div>
        <label htmlFor="d-objectives" style={label}>{tl('objectives')}</label>
        <textarea id="d-objectives" className="input-field" style={{ ...field, resize: 'vertical' }} rows={4}
          value={objectives} onChange={(e) => setObjectives(e.target.value)} aria-describedby="d-objectives-hint" />
        <p id="d-objectives-hint" style={hint}>{t('onePerLine', { max: 12 })}</p>
      </div>

      <div>
        <label htmlFor="d-prerequisites" style={label}>{tl('prerequisites')}</label>
        <textarea id="d-prerequisites" className="input-field" style={{ ...field, resize: 'vertical' }} rows={3}
          value={prerequisites} onChange={(e) => setPrerequisites(e.target.value)} aria-describedby="d-prerequisites-hint" />
        <p id="d-prerequisites-hint" style={hint}>{t('prerequisitesHint')}</p>
      </div>

      <div>
        <label htmlFor="d-tags" style={label}>{tl('tags')}</label>
        <input id="d-tags" className="input-field" style={field} value={tags} onChange={(e) => setTags(e.target.value)} aria-describedby="d-tags-hint" />
        <p id="d-tags-hint" style={hint}>{t('tagsHint')}</p>
      </div>

      <div>
        <AvatarUploader
          label={tl('thumbnail')}
          currentUrl={thumbnail.url}
          aspectRatio="16:9"
          shape="rect"
          folder="thumbnail"
          onUpload={(key: string, url: string) => setThumbnail({ key, url })}
        />
        <p style={hint}>{t('thumbnailHint')}</p>
      </div>

      <div>
        <button type="submit" className="btn-primary" disabled={saving} aria-busy={saving} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          {saving && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          {saving ? t('saving') : t('save')}
        </button>
      </div>
    </form>
  );
}
