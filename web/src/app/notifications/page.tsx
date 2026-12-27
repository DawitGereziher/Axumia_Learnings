'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { Bell, CheckCheck, Loader2, Settings } from 'lucide-react';
import PageTemplate from '@/components/PageTemplate';
import { useAuth } from '@/context/AuthContext';
import {
  INBOX_POLL_MS,
  fetchInbox,
  inboxHref,
  markAllNotificationsRead,
  markNotificationRead,
  type InboxNotification,
} from '@/lib/notifications';

export default function NotificationsPage() {
  const t = useTranslations('notifications');
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const { user, isLoading } = useAuth();
  const [items, setItems] = useState<InboxNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!isLoading && !user) router.replace('/login?redirect=%2Fnotifications');
  }, [isLoading, user, router]);

  /** Reloads the first page (also used by the 60-second poll while the tab is visible). */
  const loadFirst = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const first = await fetchInbox(1, locale);
      setItems(first.data);
      setUnread(first.unread);
      setPage(1);
      setHasMore(first.hasMore);
      setError(null);
    } catch {
      if (!quiet) setError(t('loadError'));
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [t, locale]);

  useEffect(() => {
    if (!user) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first load of the inbox from the API
    loadFirst();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') loadFirst(true);
    }, INBOX_POLL_MS);
    return () => clearInterval(timer);
  }, [user, loadFirst]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const next = await fetchInbox(page + 1, locale);
      setItems((prev) => [...prev, ...next.data.filter((n) => !prev.some((p) => p.id === n.id))]);
      setUnread(next.unread);
      setPage(next.page);
      setHasMore(next.hasMore);
    } catch {
      setError(t('loadError'));
    } finally {
      setLoadingMore(false);
    }
  };

  const markRead = async (id: string) => {
    setBusyId(id);
    try {
      await markNotificationRead(id);
      const now = new Date().toISOString();
      setItems((prev) => prev.map((n) => (n.id === id && !n.read_at ? { ...n, read_at: now } : n)));
      setUnread((u) => Math.max(u - 1, 0));
    } catch {
      setError(t('actionError'));
    } finally {
      setBusyId(null);
    }
  };

  const markAll = async () => {
    setBusyId('all');
    try {
      await markAllNotificationsRead();
      const now = new Date().toISOString();
      setItems((prev) => prev.map((n) => (n.read_at ? n : { ...n, read_at: now })));
      setUnread(0);
    } catch {
      setError(t('actionError'));
    } finally {
      setBusyId(null);
    }
  };

  if (isLoading || !user) return null;

  return (
    <PageTemplate
      title={t('title')}
      subtitle={t('subtitle')}
      headerAction={
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        <Link
          href="/notifications/settings"
          className="btn-ghost"
          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', padding: '0.55rem 1rem', borderRadius: 999 }}
        >
          <Settings size={16} aria-hidden="true" /> {t('settingsLink')}
        </Link>
        <button
          type="button"
          className="btn-ghost"
          onClick={markAll}
          disabled={unread === 0 || busyId !== null}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', padding: '0.55rem 1rem', borderRadius: 999 }}
        >
          <CheckCheck size={16} aria-hidden="true" /> {t('markAllRead')}
        </button>
        </div>
      }
    >
      <p aria-live="polite" style={{ color: 'var(--text-secondary)', marginBottom: '1rem' }}>
        {t('unreadCount', { count: unread })}
      </p>

      {error && (
        <p role="alert" style={{ color: 'var(--error)', marginBottom: '1rem' }}>{error}</p>
      )}

      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '3rem' }}>
          <Loader2 className="animate-spin" size={28} aria-hidden="true" />
        </div>
      ) : items.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--text-secondary)' }}>
          <Bell size={36} aria-hidden="true" style={{ opacity: 0.5, marginBottom: '0.75rem' }} />
          <p>{t('empty')}</p>
        </div>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {items.map((n) => {
            const href = inboxHref(n.link);
            const isUnread = !n.read_at;
            return (
              <li key={n.id} style={{
                background: 'var(--card-bg)',
                border: `1px solid ${isUnread ? 'var(--accent)' : 'var(--card-border)'}`,
                borderRadius: 14, padding: '1rem 1.25rem',
                display: 'flex', gap: '1rem', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap',
              }}>
                <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    {isUnread && (
                      <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--accent-text)', textTransform: 'uppercase' }}>
                        {t('new')}
                      </span>
                    )}
                    <h2 style={{ fontSize: '1rem', fontWeight: isUnread ? 700 : 600, margin: 0, color: 'var(--text-primary)' }}>
                      {n.title}
                    </h2>
                  </div>
                  <p style={{ margin: '0.35rem 0', color: 'var(--text-secondary)', fontSize: '0.9rem', lineHeight: 1.5 }}>{n.body}</p>
                  <time dateTime={n.created_at} style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    {format.dateTime(new Date(n.created_at), { dateStyle: 'medium', timeStyle: 'short' })}
                  </time>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                  {href && (
                    <Link
                      href={href}
                      className="btn-ghost"
                      onClick={() => { if (isUnread) markRead(n.id); }}
                      style={{ padding: '0.45rem 0.9rem', borderRadius: 999, fontSize: '0.85rem' }}
                    >
                      {t('open')}
                    </Link>
                  )}
                  {isUnread && (
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => markRead(n.id)}
                      disabled={busyId !== null}
                      style={{ padding: '0.45rem 0.9rem', borderRadius: 999, fontSize: '0.85rem' }}
                    >
                      {busyId === n.id ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}
                      {t('markRead')}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {hasMore && !loading && (
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: '1.5rem' }}>
          <button type="button" className="btn-ghost" onClick={loadMore} disabled={loadingMore}
            style={{ padding: '0.6rem 1.25rem', borderRadius: 999 }}>
            {loadingMore ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null} {t('loadMore')}
          </button>
        </div>
      )}
    </PageTemplate>
  );
}
