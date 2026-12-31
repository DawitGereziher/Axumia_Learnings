'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { api, errMsg, useAdmin, Pager, PAGE_SIZE, type CourseRow } from '@/components/admin/shared';

/** Every course: search, filter by status, publish, archive or delete. */
export default function AdminCoursesPage() {
  const tr = useTranslations('pages.admin');
  const { showToast } = useAdmin();
  const [courses, setCourses] = useState<CourseRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [courseSearch, setCourseSearch] = useState('');
  const [courseStatusFilter, setCourseStatusFilter] = useState('');

  const loadCourses = useCallback(async () => {
    const qs = new URLSearchParams({ limit: String(PAGE_SIZE), page: String(page) });
    if (courseStatusFilter) qs.set('status', courseStatusFilter);
    if (courseSearch) qs.set('search', courseSearch);
    try {
      const d = await api.get(`/courses?${qs}`);
      setCourses(d.data || []);
      setTotal(Number(d.total ?? 0));
    } catch (e) { showToast(errMsg(e), false); }
  }, [courseSearch, courseStatusFilter, page, showToast]);

  useEffect(() => {
    const t = setTimeout(() => { void loadCourses(); }, 300);
    return () => clearTimeout(t);
  }, [loadCourses]);

  const handleCourseStatus = async (courseId: string, status: string, wasPublished = false) => {
    // Taking a live course down tells its instructor; the reason goes with it.
    let reason: string | undefined;
    if (wasPublished && status !== 'published') {
      const answer = window.prompt(tr('courseTakeDownReason'));
      if (answer === null) return;
      reason = answer.trim() || undefined;
    }
    try {
      await api.patch(`/courses/${courseId}/status`, { status, reason });
      showToast(tr('courseStatusChangedTo', { status: status ?? '' }));
      loadCourses();
    } catch (e) { showToast(errMsg(e), false); }
  };

  const handleDeleteCourse = async (courseId: string) => {
    if (!confirm(tr('areYouSureYou'))) return;
    try {
      await api.post(`/courses/${courseId}/delete`);
      showToast(tr('courseDeleted'));
      loadCourses();
    } catch (e) { showToast(errMsg(e), false); }
  };

  return (
    <>
      <div>
        <div style={{ display: 'flex', gap: '1rem', marginBottom: '1.25rem', flexWrap: 'wrap' }}>
          <input aria-label={tr('searchCourseTitle')}
            type="search"
            placeholder={tr('searchCourseTitle')}
            value={courseSearch}
            onChange={(e) => { setCourseSearch(e.target.value); setPage(1); }}
            style={{ flex: 1, minWidth: 240, padding: '0.75rem 1rem', background: 'var(--overlay-1)', border: '1px solid var(--card-border)', borderRadius: 10, color: 'var(--text-primary)', outline: 'none' }}
          />
          <select
            aria-label={tr('filterByStatus')}
            value={courseStatusFilter}
            onChange={(e) => { setCourseStatusFilter(e.target.value); setPage(1); }}
            style={{ padding: '0.75rem 1rem', background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 10, color: 'var(--text-primary)', outline: 'none' }}
          >
            <option value="">{tr('allStatuses')}</option>
            <option value="published">{tr('published')}</option>
            <option value="draft">{tr('draft')}</option>
            <option value="archived">{tr('archived')}</option>
          </select>
        </div>

        <div style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, overflow: 'hidden' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr 100px 100px 200px', padding: '0.85rem 1.25rem', borderBottom: '1px solid var(--card-border)', fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
            <span>{tr('courseTitle')}</span>
            <span>{tr('instructor')}</span>
            <span>{tr('price')}</span>
            <span>{tr('status')}</span>
            <span>{tr('actions')}</span>
          </div>
          {courses.map((c) => (
            <div key={c.id} style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr 100px 100px 200px', padding: '0.9rem 1.25rem', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
              <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{c.title}</div>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>{c.instructor?.user?.email}</div>
              <div style={{ fontWeight: 700, color: 'var(--gold)', fontSize: '0.85rem' }}>{Number(c.price) === 0 ? tr('free') : tr('etb3', { cPrice: Number(c.price) })}</div>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: c.status === 'published' ? '#34d399' : '#f59e0b', textTransform: 'capitalize' }}>{c.status}</div>
              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                {c.status !== 'published' && (
                  <button onClick={() => handleCourseStatus(c.id, 'published')} style={{ padding: '0.3rem 0.6rem', borderRadius: 6, background: '#10b981', border: 'none', color: '#fff', fontWeight: 700, fontSize: '0.75rem', cursor: 'pointer' }}>
                    {tr('publish')}
                  </button>
                )}
                {c.status === 'published' && (
                  <button onClick={() => handleCourseStatus(c.id, 'draft', true)} style={{ padding: '0.3rem 0.6rem', borderRadius: 6, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)', fontWeight: 700, fontSize: '0.75rem', cursor: 'pointer' }}>
                    {tr('unpublishCourse')}
                  </button>
                )}
                {c.status !== 'archived' && (
                  <button onClick={() => handleCourseStatus(c.id, 'archived', c.status === 'published')} style={{ padding: '0.3rem 0.6rem', borderRadius: 6, background: 'rgba(245,158,11,0.2)', border: '1px solid rgba(245,158,11,0.4)', color: 'var(--warning)', fontWeight: 700, fontSize: '0.75rem', cursor: 'pointer' }}>
                    {tr('archive')}
                  </button>
                )}
                <button onClick={() => handleDeleteCourse(c.id)} style={{ padding: '0.3rem 0.6rem', borderRadius: 6, background: 'rgba(239,68,68,0.2)', border: '1px solid rgba(239,68,68,0.4)', color: 'var(--error)', fontWeight: 700, fontSize: '0.75rem', cursor: 'pointer' }}>
                  {tr('delete')}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
      <Pager page={page} total={total} pageSize={PAGE_SIZE} onPage={setPage} />
    </>
  );
}
