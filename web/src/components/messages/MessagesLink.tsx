'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { MessageSquare } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { MESSAGES_CHANGED_EVENT, MESSAGES_POLL_MS, fetchMessagesUnread } from '@/lib/messages';

/** Messages icon with the unread count, beside the notification bell (part 26). */
export default function MessagesLink({ id = 'nav-messages-link' }: { id?: string }) {
  const t = useTranslations('nav');
  const [unread, setUnread] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const count = await fetchMessagesUnread();
      if (count !== null) setUnread(count);
    } catch {
      // Offline or signed out: keep the last count.
    }
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (timer || document.visibilityState !== 'visible') return;
      timer = setInterval(refresh, MESSAGES_POLL_MS);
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
    window.addEventListener(MESSAGES_CHANGED_EVENT, refresh);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener(MESSAGES_CHANGED_EVENT, refresh);
    };
  }, [refresh]);

  const label = unread > 0 ? t('messagesUnread', { count: unread }) : t('messages');
  return (
    <Link
      id={id}
      href="/messages"
      aria-label={label}
      title={label}
      style={{
        position: 'relative', width: 38, height: 38, borderRadius: '50%',
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        border: '1px solid var(--card-border)', color: 'var(--text-primary)', textDecoration: 'none',
        flexShrink: 0,
      }}
    >
      <MessageSquare size={17} aria-hidden="true" />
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
