'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ArrowDown, ArrowUp, Eye, EyeOff, FileText, Loader2, Plus, Trash2 } from 'lucide-react';
import { authFetch } from '@/lib/auth';
import { responseError } from '@/lib/http';
import LessonEditForm, { kindOf } from '@/components/instructor/LessonEditForm';
import LessonTracksEditor from '@/components/instructor/LessonTracksEditor';
import MaterialUploader from '@/components/instructor/MaterialUploader';
import PackageButton from '@/components/instructor/PackageButton';
import AddLessonForm from './AddLessonForm';
import { CurriculumGroup, EditorCourse, EditorLesson, Readiness, groupCurriculum, move, orderBody } from './types';
import { dangerButton, field, hint, iconButton, label, panel, panelTitle, smallButton } from './styles';

interface Props {
  course: EditorCourse;
  readiness: Readiness | null;
  /** A lesson to open with its captions, from the publish checklist. */
  focusLessonId?: string | null;
  onChanged: (message: string) => void;
  onError: (message: string) => void;
}

type Tool = 'edit' | 'captions' | 'files';

/**
 * Sections with their lessons, in the order learners meet them. Everything moves with buttons,
 * so it works with a keyboard and a screen reader (WCAG 2.5.7, X-04).
 */
export default function CurriculumPanel({ course, readiness, focusLessonId, onChanged, onError }: Props) {
  const t = useTranslations('courseEditor.curriculum');
  const tk = useTranslations('courseEditor.kinds');
  const uid = useId();
  const groups = groupCurriculum(course);
  const sections = groups.filter((g) => g.section).map((g) => g.section!);
  const live = course.status === 'published';
  const [busy, setBusy] = useState(false);
  const [addingTo, setAddingTo] = useState<string | 'root' | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [newSection, setNewSection] = useState('');
  const focusRef = useRef<HTMLLIElement | null>(null);

  const needsCaptions = new Set(readiness?.items.find((i) => i.key === 'mediaAlternatives')?.lessons?.map((l) => l.lesson_id) ?? []);
  const noContent = new Set(readiness?.items.find((i) => i.key === 'lessonContent')?.lessons?.map((l) => l.lesson_id) ?? []);

  // Opened from the checklist: that lesson's captions (or its edit form) start open.
  const [open, setOpen] = useState<{ lessonId: string; tool: Tool } | null>(() =>
    focusLessonId ? { lessonId: focusLessonId, tool: needsCaptions.has(focusLessonId) ? 'captions' : 'edit' } : null,
  );

  useEffect(() => {
    if (!focusLessonId) return;
    const timer = setTimeout(() => focusRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
    return () => clearTimeout(timer);
  }, [focusLessonId]);

  const call = async (path: string, init: RequestInit, ok: string, fallback: string) => {
    if (busy) return false;
    setBusy(true);
    try {
      const res = await authFetch(path, init);
      if (!res.ok) { onError(await responseError(res, fallback)); return false; }
      onChanged(ok);
      return true;
    } catch {
      onError(fallback);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveOrder = (next: CurriculumGroup[], message: string) =>
    call(`/api/courses/${course.id}/curriculum/order`, { method: 'PUT', body: JSON.stringify(orderBody(next)) }, message, t('orderFailed'));

  const moveSection = (index: number, delta: number) => {
    const sectioned = groups.filter((g) => g.section);
    const rest = groups.filter((g) => !g.section);
    const title = sectioned[index].section!.title;
    return saveOrder([...move(sectioned, index, delta), ...rest], t('sectionMoved', { title }));
  };

  const moveLesson = (gi: number, li: number, delta: number) => {
    const next = groups.map((g, i) => (i === gi ? { ...g, lessons: move(g.lessons, li, delta) } : g));
    return saveOrder(next, t('lessonMoved', { title: groups[gi].lessons[li].title }));
  };

  const moveToSection = (lesson: EditorLesson, sectionId: string | null) => {
    const without = groups.map((g) => ({ ...g, lessons: g.lessons.filter((l) => l.id !== lesson.id) }));
    let target = without.find((g) => (g.section?.id ?? null) === sectionId);
    if (!target) { target = { section: null, lessons: [] }; without.push(target); }
    target.lessons.push(lesson);
    const name = sectionId ? sections.find((s) => s.id === sectionId)?.title ?? '' : t('noSection');
    return saveOrder(without, t('lessonMovedTo', { title: lesson.title, section: name }));
  };

  const setVisible = (lesson: EditorLesson, visible: boolean) =>
    call(`/api/courses/lessons/${lesson.id}`, { method: 'PATCH', body: JSON.stringify({ is_published: visible }) },
      visible ? t('shown', { title: lesson.title }) : t('hidden', { title: lesson.title }), t('visibilityFailed'));

  const deleteLesson = (lesson: EditorLesson) => {
    if (!confirm(t('confirmDeleteLesson', { title: lesson.title }))) return;
    call(`/api/courses/lessons/${lesson.id}`, { method: 'DELETE' }, t('lessonDeleted', { title: lesson.title }), t('deleteFailed'));
  };

  const deleteSection = (id: string, title: string, count: number) => {
    if (!confirm(count > 0 ? t('confirmDeleteSectionWithLessons', { title, count }) : t('confirmDeleteSection', { title }))) return;
    call(`/api/courses/sections/${id}`, { method: 'DELETE' }, t('sectionDeleted', { title }), t('deleteFailed'));
  };

  const rename = async (e: React.FormEvent, id: string) => {
    e.preventDefault();
    if (!renameText.trim()) return;
    if (await call(`/api/courses/sections/${id}`, { method: 'PATCH', body: JSON.stringify({ title: renameText.trim() }) }, t('sectionRenamed'), t('renameFailed'))) {
      setRenaming(null);
    }
  };

  const addSection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSection.trim()) return;
    if (await call(`/api/courses/${course.id}/sections`, { method: 'POST', body: JSON.stringify({ title: newSection.trim() }) }, t('sectionAdded', { title: newSection.trim() }), t('addSectionFailed'))) {
      setNewSection('');
    }
  };

  const addMaterial = (lessonId: string, mat: Record<string, unknown>) =>
    call(`/api/courses/lessons/${lessonId}/materials`, { method: 'POST', body: JSON.stringify(mat) }, t('fileAdded'), t('fileFailed'));

  const deleteMaterial = (id: string, name: string) => {
    if (!confirm(t('confirmDeleteFile', { name }))) return;
    call(`/api/courses/materials/${id}`, { method: 'DELETE' }, t('fileDeleted', { name }), t('deleteFailed'));
  };

  const toggle = (lessonId: string, tool: Tool) =>
    setOpen((o) => (o && o.lessonId === lessonId && o.tool === tool ? null : { lessonId, tool }));

  const lessonRow = (lesson: EditorLesson, gi: number, li: number, count: number) => {
    const kind = kindOf(lesson.content_type);
    const mediaLesson = ['video', 'youtube', 'audio'].includes(lesson.content_type ?? '');
    const hiddenLesson = lesson.is_published === false;
    const d = lesson.duration_s ?? 0;
    const tool = open?.lessonId === lesson.id ? open.tool : null;
    const panelId = `${uid}-${lesson.id}`;
    return (
      <li key={lesson.id} ref={focusLessonId === lesson.id ? focusRef : undefined}
        style={{ border: '1px solid var(--card-border)', borderRadius: 10, padding: '0.75rem', background: 'var(--bg-primary)', listStyle: 'none' }}>
        <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 220px', minWidth: 0 }}>
            <div style={{ fontWeight: 600, color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>
              <span className="sr-only">{t('lessonNumber', { n: li + 1 })} </span>{lesson.title}
            </div>
            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginTop: 4, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              <span>{kind ? tk(kind) : lesson.content_type === 'package' ? tk('package') : lesson.content_type}</span>
              {d > 0 && <span>· {t('duration', { minutes: Math.floor(d / 60), seconds: d % 60 })}</span>}
              {hiddenLesson && <span style={badge('#475569')}>{t('badgeHidden')}</span>}
              {lesson.is_free_preview && <span style={badge('#047857')}>{t('badgePreview')}</span>}
              {needsCaptions.has(lesson.id) && <span style={badge('#b91c1c')}>{t('badgeNeedsCaptions')}</span>}
              {noContent.has(lesson.id) && <span style={badge('#b91c1c')}>{t('badgeNoContent')}</span>}
              {lesson.quiz && <span style={badge('#1d4ed8')}>{t('badgeQuiz', { count: lesson.quiz._count?.questions ?? 0 })}</span>}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            <button type="button" style={iconButton} disabled={busy || li === 0} onClick={() => moveLesson(gi, li, -1)} aria-label={t('moveUp', { title: lesson.title })}>
              <ArrowUp size={15} aria-hidden="true" />
            </button>
            <button type="button" style={iconButton} disabled={busy || li === count - 1} onClick={() => moveLesson(gi, li, 1)} aria-label={t('moveDown', { title: lesson.title })}>
              <ArrowDown size={15} aria-hidden="true" />
            </button>
            {(sections.length > 0) && (
              <>
                <label htmlFor={`${panelId}-sec`} className="sr-only">{t('moveToSection', { title: lesson.title })}</label>
                <select id={`${panelId}-sec`} className="input-field" disabled={busy} value={lesson.section_id && sections.some((s) => s.id === lesson.section_id) ? lesson.section_id : ''}
                  onChange={(e) => moveToSection(lesson, e.target.value || null)} style={{ fontSize: '0.8rem', padding: '0.25rem 0.4rem', maxWidth: 170, minHeight: 32 }}>
                  {sections.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
                  <option value="">{t('noSection')}</option>
                </select>
              </>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: '0.6rem' }}>
          <button type="button" style={smallButton} aria-expanded={tool === 'edit'} aria-controls={`${panelId}-tool`} onClick={() => toggle(lesson.id, 'edit')}>{t('edit')}</button>
          {mediaLesson && (
            <button type="button" style={smallButton} aria-expanded={tool === 'captions'} aria-controls={`${panelId}-tool`} onClick={() => toggle(lesson.id, 'captions')}>{t('captions')}</button>
          )}
          <button type="button" style={smallButton} aria-expanded={tool === 'files'} aria-controls={`${panelId}-tool`} onClick={() => toggle(lesson.id, 'files')}>
            <FileText size={13} aria-hidden="true" /> {t('files', { count: lesson.materials?.length ?? 0 })}
          </button>
          <Link href={`/instructor/courses/${course.id}/quiz/${lesson.id}`} style={{ ...smallButton, textDecoration: 'none' }}>
            {lesson.quiz ? t('editQuiz') : t('addQuiz')}
          </Link>
          <PackageButton lessonId={lesson.id} hasPackage={lesson.content_type === 'package'} onChanged={onChanged} />
          <button type="button" style={smallButton} disabled={busy} onClick={() => setVisible(lesson, hiddenLesson)}
            aria-label={hiddenLesson ? t('showLabel', { title: lesson.title }) : t('hideLabel', { title: lesson.title })}>
            {hiddenLesson ? <Eye size={13} aria-hidden="true" /> : <EyeOff size={13} aria-hidden="true" />} {hiddenLesson ? (live ? t('publishLesson') : t('show')) : t('hide')}
          </button>
          <button type="button" style={dangerButton} disabled={busy} onClick={() => deleteLesson(lesson)} aria-label={t('deleteLabel', { title: lesson.title })}>
            <Trash2 size={13} aria-hidden="true" /> {t('delete')}
          </button>
        </div>

        {tool && (
          <div id={`${panelId}-tool`} style={{ marginTop: '0.75rem' }}>
            {tool === 'edit' && (
              <LessonEditForm lesson={lesson} sections={sections}
                onSaved={(m) => { setOpen(null); onChanged(m); }} onCancel={() => setOpen(null)} />
            )}
            {tool === 'captions' && (
              <LessonTracksEditor lessonId={lesson.id} contentType={lesson.content_type ?? ''} onChanged={() => onChanged(t('captionsChanged'))} />
            )}
            {tool === 'files' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                {(lesson.materials ?? []).length === 0 ? (
                  <p style={{ ...hint, margin: 0 }}>{t('noFiles')}</p>
                ) : (
                  <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {(lesson.materials ?? []).map((m) => {
                      const name = m.title || m.file_name || t('file');
                      return (
                        <li key={m.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center', color: 'var(--text-primary)', fontSize: '0.88rem' }}>
                          <span style={{ overflowWrap: 'anywhere' }}>{name}{m.file_size ? ` · ${t('megabytes', { size: (m.file_size / 1048576).toFixed(1) })}` : ''}</span>
                          <button type="button" style={dangerButton} disabled={busy} onClick={() => deleteMaterial(m.id, name)} aria-label={t('deleteFileLabel', { name })}>
                            <Trash2 size={13} aria-hidden="true" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <MaterialUploader label={t('uploadFile')} onUploaded={(mat) => addMaterial(lesson.id, { ...mat, is_downloadable: true })} />
              </div>
            )}
          </div>
        )}
      </li>
    );
  };

  const sectioned = groups.filter((g) => g.section);

  return (
    <section style={panel} aria-labelledby="curriculum-heading">
      <h2 id="curriculum-heading" style={panelTitle}>{t('heading')}</h2>
      <p style={{ ...hint, marginTop: '-0.5rem' }}>{live ? t('introLive') : t('intro')}</p>
      {busy && <p role="status" style={{ ...hint, display: 'flex', gap: 6, alignItems: 'center', margin: 0 }}><Loader2 size={14} className="animate-spin" aria-hidden="true" />{t('saving')}</p>}

      {groups.length === 0 && (
        <div style={{ textAlign: 'center', padding: '1.5rem', border: '1px dashed var(--card-border)', borderRadius: 10 }}>
          <p style={{ margin: '0 0 0.75rem', color: 'var(--text-primary)', fontWeight: 600 }}>{t('emptyTitle')}</p>
          <p style={{ ...hint, margin: '0 0 1rem' }}>{t('emptyBody')}</p>
          <button type="button" className="btn-primary" onClick={() => setAddingTo('root')}>{t('addFirstLesson')}</button>
        </div>
      )}

      {groups.map((g, gi) => {
        const s = g.section;
        const key = s?.id ?? 'root';
        const si = s ? sectioned.findIndex((x) => x.section?.id === s.id) : -1;
        return (
          <div key={key} style={{ border: '1px solid var(--card-border)', borderRadius: 12, padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
              {s && renaming === s.id ? (
                <form onSubmit={(e) => rename(e, s.id)} style={{ display: 'flex', gap: 6, flex: 1, flexWrap: 'wrap' }}>
                  <label htmlFor={`${uid}-rename-${s.id}`} className="sr-only">{t('sectionName')}</label>
                  <input id={`${uid}-rename-${s.id}`} className="input-field" value={renameText} maxLength={200} onChange={(e) => setRenameText(e.target.value)} style={{ flex: 1, minWidth: 160 }} />
                  <button type="submit" style={smallButton} disabled={busy}>{t('save')}</button>
                  <button type="button" style={smallButton} onClick={() => setRenaming(null)}>{t('cancel')}</button>
                </form>
              ) : (
                <h3 style={{ margin: 0, fontSize: '1.02rem', color: 'var(--text-primary)', flex: 1, overflowWrap: 'anywhere' }}>
                  {s ? t('sectionHeading', { n: si + 1, title: s.title }) : t('noSectionHeading')}
                  <span style={{ fontWeight: 400, color: 'var(--text-secondary)', fontSize: '0.85rem' }}> · {t('lessonCount', { count: g.lessons.length })}</span>
                </h3>
              )}
              {s && renaming !== s.id && (
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  <button type="button" style={iconButton} disabled={busy || si === 0} onClick={() => moveSection(si, -1)} aria-label={t('moveSectionUp', { title: s.title })}><ArrowUp size={15} aria-hidden="true" /></button>
                  <button type="button" style={iconButton} disabled={busy || si === sectioned.length - 1} onClick={() => moveSection(si, 1)} aria-label={t('moveSectionDown', { title: s.title })}><ArrowDown size={15} aria-hidden="true" /></button>
                  <button type="button" style={smallButton} onClick={() => { setRenaming(s.id); setRenameText(s.title); }} aria-label={t('renameLabel', { title: s.title })}>{t('rename')}</button>
                  <button type="button" style={dangerButton} disabled={busy} onClick={() => deleteSection(s.id, s.title, g.lessons.length)} aria-label={t('deleteSectionLabel', { title: s.title })}><Trash2 size={13} aria-hidden="true" /></button>
                </div>
              )}
            </div>
            {!s && sectioned.length > 0 && <p style={{ ...hint, margin: 0 }}>{t('noSectionHint')}</p>}

            {g.lessons.length > 0 ? (
              <ol style={{ margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                {g.lessons.map((l, li) => lessonRow(l, gi, li, g.lessons.length))}
              </ol>
            ) : (
              <p style={{ ...hint, margin: 0 }}>{t('sectionEmpty')}</p>
            )}

            {addingTo === key ? (
              <AddLessonForm courseId={course.id} sectionId={s?.id ?? null} courseIsLive={live}
                onAdded={(m) => { setAddingTo(null); onChanged(m); }} onCancel={() => setAddingTo(null)} />
            ) : (
              <div>
                <button type="button" style={smallButton} onClick={() => setAddingTo(key)}>
                  <Plus size={14} aria-hidden="true" /> {s ? t('addLessonTo', { title: s.title }) : t('addLesson')}
                </button>
              </div>
            )}
          </div>
        );
      })}

      {addingTo === 'root' && !groups.some((g) => !g.section) && (
        <AddLessonForm courseId={course.id} sectionId={null} courseIsLive={live}
          onAdded={(m) => { setAddingTo(null); onChanged(m); }} onCancel={() => setAddingTo(null)} />
      )}

      <form onSubmit={addSection} style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 240px' }}>
          <label htmlFor={`${uid}-new-section`} style={label}>{t('newSection')}</label>
          <input id={`${uid}-new-section`} className="input-field" style={field} maxLength={200} value={newSection} onChange={(e) => setNewSection(e.target.value)} aria-describedby={`${uid}-new-section-hint`} />
        </div>
        <button type="submit" className="btn-secondary" disabled={busy || !newSection.trim()} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Plus size={15} aria-hidden="true" /> {t('addSection')}
        </button>
        <p id={`${uid}-new-section-hint`} style={{ ...hint, flexBasis: '100%', margin: 0 }}>{t('newSectionHint')}</p>
      </form>
    </section>
  );
}

const badge = (color: string): React.CSSProperties => ({
  color,
  border: `1px solid ${color}55`,
  background: `${color}14`,
  borderRadius: 99,
  padding: '0 0.45rem',
  fontWeight: 600,
});
