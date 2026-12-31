'use client';

// A study group's private board (phase E). Posts are plain text: links, phone numbers and
// emails are removed by the server.

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Flag, Trash2 } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';

interface Group {
  id: string;
  name: string;
  cohort_id: string;
  members: { id: string; first_name: string | null }[];
  posts: { id: string; body: string; created_at: string; mine: boolean; author: string | null }[];
}

export default function StudyGroupPage() {
  const t = useTranslations('cohorts');
  const format = useFormatter();
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const { user, isLoading: authLoading } = useAuth();
  const [g, setG] = useState<Group | null>(null);
  const [failed, setFailed] = useState(false);
  const [text, setText] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!authLoading && !user) router.push(`/login?redirect=${encodeURIComponent(`/cohorts/groups/${id}`)}`);
  }, [authLoading, user, router, id]);

  const load = useCallback(() => {
    authFetch(`/api/cohorts/groups/${id}`).then((r) => (r.ok ? r.json() : Promise.reject(r))).then(setG).catch(() => setFailed(true));
  }, [id]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads this page's data from the API
  useEffect(() => { if (user) load(); }, [user, load]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    const res = await authFetch(`/api/cohorts/groups/${id}/posts`, { method: 'POST', body: JSON.stringify({ body: text }) });
    if (res.ok) { setText(''); load(); } else setNotice(t('failed'));
  };
  const remove = async (postId: string) => {
    await authFetch(`/api/cohorts/posts/${postId}`, { method: 'DELETE' });
    load();
  };
  const report = async (postId: string) => {
    const res = await authFetch(`/api/cohorts/posts/${postId}/report`, { method: 'POST' });
    setNotice(res.ok ? t('reported') : t('failed'));
  };

  if (authLoading || (!g && !failed)) return <PageTemplate><LoadingState /></PageTemplate>;
  if (failed || !g) return <PageTemplate><ErrorState /></PageTemplate>;

  return (
    <PageTemplate>
      <div style={{ maxWidth: 760, margin: '0 auto', padding: '2rem 1rem' }}>
        <Link href={`/cohorts/${g.cohort_id}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)', textDecoration: 'none', marginBottom: '1rem' }}>
          <ArrowLeft aria-hidden="true" size={16} /> {t('backToCohort')}
        </Link>
        <h1 style={{ fontSize: '1.5rem', margin: '0 0 0.25rem' }}>{g.name}</h1>
        <p style={{ color: 'var(--text-secondary)', margin: '0 0 0.5rem' }}>{g.members.map((m) => m.first_name || t('member')).join(', ')}</p>
        <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0 0 1rem' }}>{t('groupRules')}</p>
        {notice && <p role="status">{notice}</p>}
        <ul aria-live="polite" style={{ listStyle: 'none', padding: 0, display: 'grid', gap: '0.6rem', margin: '0 0 1rem' }}>
          {g.posts.length === 0 && <li style={{ color: 'var(--text-secondary)' }}>{t('noPosts')}</li>}
          {g.posts.map((p) => (
            <li key={p.id} style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 12, padding: '0.75rem 1rem' }}>
              <p style={{ margin: '0 0 0.25rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                {p.author || t('member')} · {format.dateTime(new Date(p.created_at), { dateStyle: 'medium', timeStyle: 'short' })}
              </p>
              <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{p.body}</p>
              <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                {p.mine ? (
                  <button type="button" className="btn-ghost" onClick={() => remove(p.id)}><Trash2 aria-hidden="true" size={14} /> {t('delete')}</button>
                ) : (
                  <button type="button" className="btn-ghost" onClick={() => report(p.id)}><Flag aria-hidden="true" size={14} /> {t('report')}</button>
                )}
              </div>
            </li>
          ))}
        </ul>
        <form onSubmit={send} style={{ display: 'grid', gap: 8 }}>
          <label style={{ display: 'grid', gap: 6 }}>
            {t('writePost')}
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={2000}
              style={{ padding: '0.6rem', borderRadius: 10, border: '1px solid var(--card-border)', background: 'var(--bg-surface)', color: 'var(--text-primary)', font: 'inherit' }} />
          </label>
          <div><button type="submit" className="btn-primary" disabled={!text.trim()}>{t('send')}</button></div>
        </form>
      </div>
    </PageTemplate>
  );
}
