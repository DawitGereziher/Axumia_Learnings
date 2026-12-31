'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { BookOpen, Loader2, Pencil, Plus, Users, Star, Eye } from 'lucide-react';
import Navbar from '@/components/Navbar';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';
import { readErrorBody, responseError } from '@/lib/http';

interface MyCourse {
  id: string;
  title: string;
  slug: string;
  status: 'draft' | 'published' | 'archived';
  price: string | number;
  currency?: string;
  thumbnail_url?: string | null;
  thumbnail?: string | null;
  updated_at?: string;
  lessons?: unknown[];
  _count?: { purchases?: number; courseReviews?: number };
}

const STATUS_STYLE: Record<MyCourse['status'], { color: string; bg: string }> = {
  draft:     { color: '#92400e', bg: 'rgba(245,158,11,0.15)' },
  published: { color: '#047857', bg: 'rgba(16,185,129,0.15)' },
  archived:  { color: '#475569', bg: 'rgba(100,116,139,0.15)' },
};

/** Instructor "My courses" (S-03): every course of the signed-in instructor, any status. */
export default function InstructorCoursesPage() {
  const t = useTranslations('pages.instructorCourses');
  const format = useFormatter();
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const [courses, setCourses] = useState<MyCourse[] | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [publishing, setPublishing] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await authFetch('/api/courses/instructor/mine');
      if (!res.ok) {
        setError(await responseError(res, t('loadFailed')));
        setCourses([]);
        return;
      }
      setCourses(await res.json());
    } catch {
      setError(t('loadFailed'));
      setCourses([]);
    }
  }, [t]);

  useEffect(() => {
    if (isLoading) return;
    if (user && user.role !== 'instructor' && user.role !== 'admin') {
      router.replace('/dashboard');
      return;
    }
    if (user) queueMicrotask(() => { void load(); });
  }, [user, isLoading, router, load]);

  const publish = async (course: MyCourse) => {
    setPublishing(course.id);
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/courses/${course.id}/publish`, { method: 'POST' });
      if (!res.ok) {
        const body = await readErrorBody(res);
        // Not ready yet: the editor's checklist shows what is left.
        if (body.code === 'COURSE_NOT_READY' || body.code === 'MEDIA_ALTERNATIVES_MISSING') {
          router.push(`/instructor/courses/${course.id}?tab=publish`);
          return;
        }
        setError(await responseError(res, t('publishFailed')));
        return;
      }
      setNotice(t('published', { title: course.title }));
      await load();
    } catch {
      setError(t('publishFailed'));
    } finally {
      setPublishing(null);
    }
  };

  const restore = async (course: MyCourse) => {
    setPublishing(course.id);
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/courses/${course.id}/restore`, { method: 'POST' });
      if (!res.ok) { setError(await responseError(res, t('restoreFailed'))); return; }
      setNotice(t('restored', { title: course.title }));
      await load();
    } catch {
      setError(t('restoreFailed'));
    } finally {
      setPublishing(null);
    }
  };

  const price = (c: MyCourse) => {
    const n = Number(c.price);
    if (!n) return t('free');
    return format.number(n, { style: 'currency', currency: c.currency || 'ETB' });
  };

  return (
    <main style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', background: 'var(--bg-primary)' }}>
      <Navbar />
      <div id="main-content" className="container" style={{ paddingTop: 100, paddingBottom: '4rem', flex: 1 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.75rem' }}>
          <div>
            <h1 style={{ fontFamily: 'Outfit,sans-serif', fontWeight: 800, fontSize: 'clamp(1.6rem,3vw,2.2rem)', margin: 0, color: 'var(--text-primary)' }}>
              {t('title')}
            </h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginTop: '0.35rem' }}>{t('subtitle')}</p>
          </div>
          <Link href="/instructor/courses/new" className="btn-primary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none' }}>
            <Plus size={16} aria-hidden="true" /> {t('newCourse')}
          </Link>
        </div>

        {error && (
          <p role="alert" style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', color: 'var(--error, #b91c1c)', borderRadius: 12, padding: '0.75rem 1rem', marginBottom: '1.25rem' }}>
            {error}
          </p>
        )}
        {notice && (
          <p role="status" style={{ background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.3)', color: 'var(--text-primary)', borderRadius: 12, padding: '0.75rem 1rem', marginBottom: '1.25rem' }}>
            {notice}
          </p>
        )}

        {courses === null ? (
          <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-secondary)' }}>
            <Loader2 size={18} className="animate-spin" aria-hidden="true" /> {t('loading')}
          </div>
        ) : courses.length === 0 && !error ? (
          <div style={{ textAlign: 'center', padding: '3rem 1rem', background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 18 }}>
            <BookOpen size={36} aria-hidden="true" style={{ color: 'var(--text-muted)', marginBottom: '0.75rem' }} />
            <h2 style={{ fontWeight: 800, fontSize: '1.15rem', margin: '0 0 0.5rem', color: 'var(--text-primary)' }}>{t('emptyTitle')}</h2>
            <p style={{ color: 'var(--text-secondary)', marginBottom: '1.25rem' }}>{t('emptyBody')}</p>
            <Link href="/instructor/courses/new" className="btn-primary" style={{ textDecoration: 'none' }}>{t('newCourse')}</Link>
          </div>
        ) : (
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '1rem', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
            {courses.map((c) => {
              const st = STATUS_STYLE[c.status] ?? STATUS_STYLE.draft;
              const thumb = c.thumbnail_url || c.thumbnail;
              return (
                <li key={c.id} style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 18, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                  <div style={{ aspectRatio: '16 / 9', background: 'var(--bg-secondary)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {thumb
                      ? <img src={thumb} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      : <BookOpen size={32} aria-hidden="true" style={{ color: 'var(--text-muted)' }} />}
                  </div>
                  <div style={{ padding: '1rem 1.1rem', display: 'flex', flexDirection: 'column', gap: '0.6rem', flex: 1 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                      <h2 style={{ fontSize: '1rem', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>{c.title}</h2>
                      <span style={{ background: st.bg, color: st.color, borderRadius: 999, padding: '2px 10px', fontSize: '0.72rem', fontWeight: 800, whiteSpace: 'nowrap' }}>
                        {t(`status.${c.status}`)}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: '0.9rem', flexWrap: 'wrap', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      <span>{price(c)}</span>
                      <span>{t('lessons', { count: c.lessons?.length ?? 0 })}</span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Users size={13} aria-hidden="true" /> {t('students', { count: c._count?.purchases ?? 0 })}
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Star size={13} aria-hidden="true" /> {t('reviews', { count: c._count?.courseReviews ?? 0 })}
                      </span>
                    </div>
                    {c.updated_at && (
                      <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0 }}>
                        {t('updated', { date: format.dateTime(new Date(c.updated_at), { dateStyle: 'medium' }) })}
                      </p>
                    )}
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: 'auto', paddingTop: '0.5rem' }}>
                      <Link href={`/instructor/courses/${c.id}`} className="btn-secondary" aria-label={t('editCourse', { title: c.title })} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, textDecoration: 'none' }}>
                        <Pencil size={14} aria-hidden="true" /> {t('edit')}
                      </Link>
                      {c.status === 'published' && (
                        <Link href={`/courses/${c.slug}`} className="btn-secondary" aria-label={t('viewCourse', { title: c.title })} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, textDecoration: 'none' }}>
                          <Eye size={14} aria-hidden="true" /> {t('view')}
                        </Link>
                      )}
                      {c.status === 'draft' && (
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={publishing === c.id}
                          onClick={() => publish(c)}
                          aria-label={t('publishCourse', { title: c.title })}
                        >
                          {publishing === c.id ? t('publishing') : t('publish')}
                        </button>
                      )}
                      {c.status === 'archived' && (
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={publishing === c.id}
                          onClick={() => restore(c)}
                          aria-label={t('restoreCourse', { title: c.title })}
                        >
                          {t('restore')}
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </main>
  );
}
