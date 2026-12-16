// lib/notifications.ts — the signed-in user's in-app inbox (GET/PATCH/POST /api/notifications).
import { authFetch } from './auth';

export interface InboxNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  /** Path inside this app, or null */
  link: string | null;
  read_at: string | null;
  created_at: string;
}

export interface InboxPage {
  data: InboxNotification[];
  total: number;
  unread: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

/** Fired after the inbox changes on this page, so the navbar bell refreshes its count at once. */
export const INBOX_CHANGED_EVENT = 'axumia:inbox-changed';

/** How often the bell asks for the unread count while the tab is visible. */
export const INBOX_POLL_MS = 60_000;

export function announceInboxChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(INBOX_CHANGED_EVENT));
}

/** Only links inside this app are followed. */
export function inboxHref(link: string | null): string | null {
  return link && link.startsWith('/') && !link.startsWith('//') ? link : null;
}

export async function fetchUnreadCount(): Promise<number | null> {
  const res = await authFetch('/api/notifications/unread-count');
  if (!res.ok) return null;
  const body = (await res.json()) as { unread?: number };
  return typeof body.unread === 'number' ? body.unread : null;
}

export async function fetchInbox(page = 1): Promise<InboxPage> {
  const res = await authFetch(`/api/notifications?page=${page}`);
  if (!res.ok) throw new Error(`inbox ${res.status}`);
  return (await res.json()) as InboxPage;
}

export async function markNotificationRead(id: string): Promise<void> {
  const res = await authFetch(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' });
  if (!res.ok) throw new Error(`mark read ${res.status}`);
  announceInboxChanged();
}

export async function markAllNotificationsRead(): Promise<void> {
  const res = await authFetch('/api/notifications/read-all', { method: 'POST' });
  if (!res.ok) throw new Error(`mark all read ${res.status}`);
  announceInboxChanged();
}
