'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { ArrowLeft, Loader2 } from 'lucide-react';
import Navbar from '@/components/Navbar';
import { authFetch } from '@/lib/auth';
import { responseError } from '@/lib/http';
import { COURSE_LANGUAGES, COURSE_LEVELS } from '@/components/instructor/course-editor/types';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

interface Category { id: string; name: string }

const labelStyle: React.CSSProperties = { display: 'block', fontWeight: 600, fontSize: '0.9rem', marginBottom: '0.35rem', color: 'var(--text-primary)' };
const hintStyle: React.CSSProperties = { fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0.3rem 0 0' };

/**
 * Starting a course (docs/COURSE_FLOW.md §3): four answers, then the draft is saved on the
 * server and the instructor continues in the editor. Nothing is filled in for them.
 */
export default function StartCoursePage() {
  const t = useTranslations('courseEditor.start');
  const tl = useTranslations('courseEditor.labels');
  const locale = useLocale();
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState<string>((COURSE_LANGUAGES as readonly string[]).includes(locale) ? locale : 'am');
  const [level, setLevel] = useState<string>('beginner');
  const [categoryId, setCategoryId] = useState('');
  const [categories, setCategories] = useState<Category[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const sent = useRef(false);

  useEffect(() => {
    fetch(`${API}/api/courses/categories`)
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => { if (Array.isArray(data)) setCategories(data); })
      .catch(() => {});
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sent.current) return; // one course per press, even on a double click
    if (!title.trim()) { setError(t('titleRequired')); return; }
    sent.current = true;
    setSaving(true);
    setError('');
    try {
      const res = await authFetch('/api/courses', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          language,
          level,
          category_id: categoryId || undefined,
        }),
      });
      if (!res.ok) {
        setError(await responseError(res, t('createFailed')));
        sent.current = false;
        return;
      }
      const course = await res.json();
      router.push(`/instructor/courses/${course.id}?created=1`);
    } catch {
      setError(t('createFailed'));
      sent.current = false;
    } finally {
      setSaving(false);
    }
  };

  return (
    <main style={{ minHeight: '100vh', background: 'var(--bg-primary)' }}>
      <Navbar />
      <div className="container" style={{ maxWidth: 680, paddingTop: '6rem', paddingBottom: '4rem' }}>
        <Link href="/instructor/courses" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)', textDecoration: 'none', fontSize: '0.9rem' }}>
          <ArrowLeft size={16} aria-hidden="true" /> {t('back')}
        </Link>
        <h1 style={{ fontFamily: 'Outfit, sans-serif', fontSize: '1.9rem', fontWeight: 800, margin: '1rem 0 0.4rem', color: 'var(--text-primary)' }}>{t('title')}</h1>
        <p style={{ color: 'var(--text-secondary)', marginBottom: '1.75rem' }}>{t('intro')}</p>

        <form onSubmit={submit} className="card" style={{ padding: '1.75rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }} noValidate>
          {error && <p role="alert" style={{ margin: 0, color: '#b91c1c', fontWeight: 600 }}>{error}</p>}

          <div>
            <label htmlFor="start-title" style={labelStyle}>{tl('title')}</label>
            <input id="start-title" className="input-field" style={{ width: '100%' }} value={title} maxLength={200}
              onChange={(e) => setTitle(e.target.value)} aria-describedby="start-title-hint" required />
            <p id="start-title-hint" style={hintStyle}>{t('titleHint')}</p>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem' }}>
            <div>
              <label htmlFor="start-language" style={labelStyle}>{tl('language')}</label>
              <select id="start-language" className="input-field" style={{ width: '100%' }} value={language} onChange={(e) => setLanguage(e.target.value)}>
                {COURSE_LANGUAGES.map((l) => <option key={l} value={l}>{tl(`languages.${l}`)}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="start-level" style={labelStyle}>{tl('level')}</label>
              <select id="start-level" className="input-field" style={{ width: '100%' }} value={level} onChange={(e) => setLevel(e.target.value)}>
                {COURSE_LEVELS.map((l) => <option key={l} value={l}>{tl(`levels.${l}`)}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="start-category" style={labelStyle}>{tl('category')}</label>
              <select id="start-category" className="input-field" style={{ width: '100%' }} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">{tl('chooseLater')}</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
          </div>

          <p style={{ ...hintStyle, margin: 0 }}>{t('afterwards')}</p>

          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button type="submit" className="btn-primary" disabled={saving} aria-busy={saving} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {saving && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
              {saving ? t('creating') : t('create')}
            </button>
            <Link href="/instructor/courses" className="btn-ghost" style={{ textDecoration: 'none' }}>{t('cancel')}</Link>
          </div>
        </form>
      </div>
    </main>
  );
}
