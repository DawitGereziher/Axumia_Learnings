'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Bell } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { INBOX_CHANGED_EVENT, INBOX_POLL_MS, fetchUnreadCount } from '@/lib/notifications';

/**
 * Bell with the unread count, linking to /notifications. Asks the API every minute while the tab
 * is visible, at once when the tab comes back, and after the inbox changes on this page.
 */
export default function NotificationBell({ id = 'nav-notifications-link' }: { id?: string }) {
  const t = useTranslations('nav');
  const [unread, setUnread] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const count = await fetchUnreadCount();
      if (count !== null) setUnread(count);
    } catch {
      // Offline or signed out: keep the last count.
    }
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (timer || document.visibilityState !== 'visible') return;
      timer = setInterval(refresh, INBOX_POLL_MS);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        refresh();
        start();
      } else stop();
    };
    // Loads the count from the API; the state changes only after the response arrives.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refresh();
    start();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener(INBOX_CHANGED_EVENT, refresh);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener(INBOX_CHANGED_EVENT, refresh);
    };
  }, [refresh]);

  const label = unread > 0 ? t('notificationsUnread', { count: unread }) : t('notifications');
  return (
    <Link
      id={id}
      href="/notifications"
      aria-label={label}
      title={label}
      style={{
        position: 'relative', width: 38, height: 38, borderRadius: '50%',
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        border: '1px solid var(--card-border)', color: 'var(--text-primary)', textDecoration: 'none',
        flexShrink: 0,
      }}
    >
      <Bell size={17} aria-hidden="true" />
      {unread > 0 && (
        <span aria-hidden="true" style={{
          position: 'absolute', top: -4, insetInlineEnd: -4, minWidth: 18, height: 18, padding: '0 5px',
          borderRadius: 999, background: 'var(--error, #dc2626)', color: 'var(--text-primary)',
          fontSize: '0.68rem', fontWeight: 700, lineHeight: '18px', textAlign: 'center',
        }}>
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </Link>
  );
}
