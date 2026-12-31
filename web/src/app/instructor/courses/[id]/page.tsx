'use client';

import React, { use, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ArrowLeft, ExternalLink, Loader2, PlayCircle, Tags, Sparkles, Users } from 'lucide-react';
import Navbar from '@/components/Navbar';
import ReviewList from '@/components/reviews/ReviewList';
import InstructorResponseForm from '@/components/reviews/InstructorResponseForm';
import { authFetch } from '@/lib/auth';
import { readErrorBody, responseError } from '@/lib/http';
import DetailsPanel from '@/components/instructor/course-editor/DetailsPanel';
import CurriculumPanel from '@/components/instructor/course-editor/CurriculumPanel';
import PricingPanel from '@/components/instructor/course-editor/PricingPanel';
import PublishPanel from '@/components/instructor/course-editor/PublishPanel';
import type { EditorCourse, EditorTab, Readiness } from '@/components/instructor/course-editor/types';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';
const TABS: EditorTab[] = ['details', 'curriculum', 'pricing', 'publish', 'reviews'];

const STATUS_COLOR: Record<EditorCourse['status'], string> = {
  draft: '#92400e',
  published: '#047857',
  archived: '#475569',
};

/**
 * The course editor (docs/COURSE_FLOW.md §3): details, curriculum, pricing and the publish
 * checklist, each saved on its own, with the course's status and its actions on top.
 */
export default function CourseEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const t = useTranslations('courseEditor.page');
  const { id: courseId } = use(params);
  const [course, setCourse] = useState<EditorCourse | null>(null);
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [tab, setTab] = useState<EditorTab>('details');
  const [focusLesson, setFocusLesson] = useState<string | null>(null);
  const [acting, setActing] = useState(false);
  const [respondingTo, setRespondingTo] = useState<string | null>(null);
  // Each panel remounts after a reload, so its form shows what the server saved.
  const [version, setVersion] = useState(0);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const load = useCallback(async () => {
    try {
      const [cRes, rRes] = await Promise.all([
        authFetch(`/api/courses/${courseId}`),
        authFetch(`/api/courses/${courseId}/readiness`),
      ]);
      if (!cRes.ok) { setLoadError(await responseError(cRes, t('loadFailed'))); return; }
      setCourse(await cRes.json());
      setReadiness(rRes.ok ? await rRes.json() : null);
      setVersion((v) => v + 1);
    } catch {
      setLoadError(t('loadFailed'));
    }
  }, [courseId, t]);

  useEffect(() => {
    queueMicrotask(() => {
      void load();
      // Links from the course list and the start page open a given part of the editor.
      const q = new URLSearchParams(window.location.search);
      if (q.get('created') === '1') setMessage(t('created'));
      const fromUrl = q.get('tab') as EditorTab | null;
      if (fromUrl && TABS.includes(fromUrl)) setTab(fromUrl);
    });
    fetch(`${API}/api/courses/categories`).then((r) => (r.ok ? r.json() : [])).then((d) => Array.isArray(d) && setCategories(d)).catch(() => {});
  }, [load, t]);

  const changed = (msg: string) => { setError(''); setMessage(msg); load(); };
  const failed = (msg: string) => { setMessage(''); setError(msg); };

  const openTab = (next: EditorTab, lessonId?: string) => {
    setTab(next);
    setFocusLesson(lessonId ?? null);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', next);
    url.searchParams.delete('created');
    window.history.replaceState(null, '', url.toString());
  };

  const onTabKey = (e: React.KeyboardEvent, i: number) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const j = e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : (i + d + TABS.length) % TABS.length;
    openTab(TABS[j]);
    tabRefs.current[TABS[j]]?.focus();
  };

  const statusAction = async (action: 'publish' | 'unpublish' | 'archive' | 'restore') => {
    if (!course) return;
    if (action === 'unpublish' && !confirm(t('confirmUnpublish'))) return;
    if (action === 'archive' && !confirm(t('confirmArchive'))) return;
    setActing(true);
    setError('');
    setMessage('');
    try {
      const res = action === 'archive'
        ? await authFetch(`/api/courses/${course.id}`, { method: 'DELETE' })
        : await authFetch(`/api/courses/${course.id}/${action}`, { method: 'POST' });
      if (!res.ok) {
        const body = await readErrorBody(res);
        if (action === 'publish' && (body.code === 'COURSE_NOT_READY' || body.code === 'MEDIA_ALTERNATIVES_MISSING')) {
          setError(t('notReady'));
          openTab('publish');
        } else {
          setError(await responseError(res, t('actionFailed')));
        }
        await load();
        return;
      }
      changed(t(`done.${action}`));
    } catch {
      setError(t('actionFailed'));
    } finally {
      setActing(false);
    }
  };

  if (loadError && !course) {
    return (
      <main style={{ minHeight: '100vh' }}>
        <Navbar />
        <div className="container" style={{ paddingTop: '7rem', maxWidth: 640 }}>
          <h1 style={{ fontSize: '1.4rem', color: 'var(--text-primary)' }}>{t('loadFailedTitle')}</h1>
          <p role="alert" style={{ color: 'var(--text-secondary)' }}>{loadError}</p>
          <Link href="/instructor/courses" className="btn-secondary" style={{ textDecoration: 'none' }}>{t('backToCourses')}</Link>
        </div>
      </main>
    );
  }

  if (!course) {
    return (
      <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <p role="status" style={{ display: 'flex', gap: 8, alignItems: 'center', color: 'var(--text-secondary)' }}>
          <Loader2 size={18} className="animate-spin" aria-hidden="true" /> {t('loading')}
        </p>
      </main>
    );
  }

  const left = readiness ? readiness.items.filter((i) => i.required && !i.ok).length : 0;
  const lessonCount = course.lessons?.length ?? 0;
  const hiddenCount = (course.lessons ?? []).filter((l) => l.is_published === false).length;

  return (
    <main style={{ minHeight: '100vh', background: 'var(--bg-primary)' }}>
      <Navbar />
      <div className="container" style={{ maxWidth: 1000, paddingTop: '6rem', paddingBottom: '4rem' }}>
        <Link href="/instructor/courses" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)', textDecoration: 'none', fontSize: '0.9rem' }}>
          <ArrowLeft size={16} aria-hidden="true" /> {t('backToCourses')}
        </Link>

        <header style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap', alignItems: 'flex-start', margin: '1rem 0 1.25rem' }}>
          <div style={{ minWidth: 0, flex: '1 1 320px' }}>
            <h1 style={{ fontFamily: 'Outfit, sans-serif', fontSize: '1.75rem', fontWeight: 800, margin: 0, color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>{course.title}</h1>
            <p style={{ margin: '0.4rem 0 0', display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
              <span style={{ color: STATUS_COLOR[course.status], border: `1px solid ${STATUS_COLOR[course.status]}55`, background: `${STATUS_COLOR[course.status]}14`, borderRadius: 99, padding: '0.1rem 0.6rem', fontWeight: 700, fontSize: '0.8rem' }}>
                {t(`status.${course.status}`)}
              </span>
              <span>{t(`statusMeans.${course.status}`)}</span>
            </p>
            <p style={{ margin: '0.35rem 0 0', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
              {t('summary', { lessonCount, hiddenCount })}
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {course.status === 'draft' && (
              <button type="button" className="btn-primary" disabled={acting} aria-busy={acting} onClick={() => statusAction('publish')}>
                {acting ? t('working') : left > 0 ? t('publishLeft', { count: left }) : t('publish')}
              </button>
            )}
            {course.status === 'published' && (
              <button type="button" className="btn-secondary" disabled={acting} onClick={() => statusAction('unpublish')}>{t('unpublish')}</button>
            )}
            {course.status !== 'archived' && (
              <button type="button" className="btn-ghost" disabled={acting} onClick={() => statusAction('archive')}>{t('archive')}</button>
            )}
            {course.status === 'archived' && (
              <button type="button" className="btn-primary" disabled={acting} onClick={() => statusAction('restore')}>{t('restore')}</button>
            )}
            <Link href={`/courses/${course.slug || course.id}`} className="btn-ghost" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, textDecoration: 'none' }}>
              <ExternalLink size={15} aria-hidden="true" /> {t('viewPage')}
            </Link>
            {lessonCount > 0 && (
              <Link href={`/instructor/courses/${course.id}/skills`} className="btn-ghost" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, textDecoration: 'none' }}>
                <Tags size={15} aria-hidden="true" /> {t('skills')}
              </Link>
            )}
            {lessonCount > 0 && (
              <Link href={`/instructor/courses/${course.id}/ai`} className="btn-ghost" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, textDecoration: 'none' }}>
                <Sparkles size={15} aria-hidden="true" /> {t('aiHelper')}
              </Link>
            )}
            {lessonCount > 0 && (
              <Link href={`/instructor/courses/${course.id}/cohorts`} className="btn-ghost" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, textDecoration: 'none' }}>
                <Users size={15} aria-hidden="true" /> {t('cohorts')}
              </Link>
            )}
            {lessonCount > 0 && (
              <Link href={`/courses/${course.slug || course.id}/learn`} className="btn-ghost" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, textDecoration: 'none' }}>
                <PlayCircle size={15} aria-hidden="true" /> {t('openPlayer')}
              </Link>
            )}
          </div>
        </header>

        <div aria-live="polite" role="status">
          {message && <p style={{ background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.3)', color: 'var(--text-primary)', borderRadius: 10, padding: '0.7rem 1rem', margin: '0 0 1rem' }}>{message}</p>}
        </div>
        {error && <p role="alert" style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.35)', color: 'var(--text-primary)', borderRadius: 10, padding: '0.7rem 1rem', margin: '0 0 1rem' }}>{error}</p>}

        <div role="tablist" aria-label={t('partsLabel')} style={{ display: 'flex', gap: 4, flexWrap: 'wrap', borderBottom: '1px solid var(--card-border)', marginBottom: '1.25rem' }}>
          {TABS.map((k, i) => (
            <button key={k} ref={(el) => { tabRefs.current[k] = el; }} type="button" role="tab" id={`tab-${k}`} aria-controls={`panel-${k}`}
              aria-selected={tab === k} tabIndex={tab === k ? 0 : -1} onClick={() => openTab(k)} onKeyDown={(e) => onTabKey(e, i)}
              style={{ background: 'none', border: 'none', borderBottom: tab === k ? '3px solid var(--accent, #0c3b2e)' : '3px solid transparent', padding: '0.6rem 0.9rem', cursor: 'pointer', fontWeight: tab === k ? 700 : 500, color: 'var(--text-primary)', fontSize: '0.92rem', minHeight: 44 }}>
              {t(`tabs.${k}`)}
              {k === 'publish' && left > 0 && course.status !== 'published' && (
                <span style={{ marginInlineStart: 6, background: '#b91c1c', color: '#fff', borderRadius: 99, padding: '0 0.45rem', fontSize: '0.75rem' }}>
                  <span className="sr-only">{t('itemsLeft', { count: left })}</span><span aria-hidden="true">{left}</span>
                </span>
              )}
            </button>
          ))}
        </div>

        <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
          {tab === 'details' && <DetailsPanel key={`d${version}`} course={course} categories={categories} onSaved={changed} onError={failed} />}
          {tab === 'curriculum' && <CurriculumPanel course={course} readiness={readiness} focusLessonId={focusLesson} onChanged={changed} onError={failed} />}
          {tab === 'pricing' && <PricingPanel key={`p${version}`} course={course} onSaved={changed} />}
          {tab === 'publish' && <PublishPanel readiness={readiness} onFix={openTab} />}
          {tab === 'reviews' && (
            <section style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <p style={{ color: 'var(--text-secondary)', margin: 0 }}>{t('reviewsIntro')}</p>
              {respondingTo && (
                <InstructorResponseForm courseId={course.id} reviewId={respondingTo}
                  onResponseSubmitted={() => setRespondingTo(null)} onCancel={() => setRespondingTo(null)} />
              )}
              <ReviewList courseId={course.id} showWriteReview={false} onWriteReview={() => {}} userHasReviewed={false} />
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
