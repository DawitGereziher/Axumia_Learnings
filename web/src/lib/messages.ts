import { authFetch } from './auth';
import { responseError } from './http';

/** Private messages (platform checklist part 26). */
export type ContextType = 'course' | 'booking' | 'help_request';

export interface Person {
  id: string;
  first_name: string | null;
  last_name: string | null;
  image: string | null;
}

export interface ConversationSummary {
  id: string;
  context_type: ContextType;
  context_id: string;
  context_title: string;
  other: Person;
  blocked: boolean;
  last_message: { body: string | null; from_me: boolean; created_at: string } | null;
  last_message_at: string | null;
  unread: number;
}

export interface Message {
  id: string;
  from_me: boolean;
  body: string | null;
  removed: 'sender' | 'admin' | 'deleted' | null;
  created_at: string;
}

export interface ConversationThread {
  id: string;
  context_type: ContextType;
  context_id: string;
  context_title: string;
  other: Person;
  blocked_by_me: boolean;
  can_send: boolean;
  other_read_at: string | null;
  has_more: boolean;
  messages: Message[];
}

export const REPORT_REASONS = ['harassment', 'spam', 'scam', 'inappropriate', 'off_platform_payment', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const MESSAGES_CHANGED_EVENT = 'axumia:messages-changed';
export const MESSAGES_POLL_MS = 60_000;
export const THREAD_POLL_MS = 10_000;

export function announceMessagesChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(MESSAGES_CHANGED_EVENT));
}

async function json<T>(res: Response, fallback: string): Promise<T> {
  if (!res.ok) throw new Error(await responseError(res, fallback));
  return res.json() as Promise<T>;
}

export function personName(p: Person | null | undefined, fallback: string) {
  const name = [p?.first_name, p?.last_name].filter(Boolean).join(' ').trim();
  return name || fallback;
}

export async function fetchMessagesUnread(): Promise<number | null> {
  const res = await authFetch('/api/messages/unread-count');
  if (!res.ok) return null;
  const body = (await res.json()) as { unread: number };
  return body.unread;
}

export async function listConversations(page = 1) {
  return json<{ data: ConversationSummary[]; has_more: boolean }>(
    await authFetch(`/api/messages/conversations?page=${page}`),
    'Your messages could not be loaded',
  );
}

export async function getConversation(id: string, before?: string) {
  const q = before ? `?before=${encodeURIComponent(before)}` : '';
  return json<ConversationThread>(await authFetch(`/api/messages/conversations/${id}${q}`), 'The conversation could not be loaded');
}

export async function startConversation(contextType: ContextType, contextId: string, recipientId?: string) {
  return json<{ id: string; created: boolean }>(
    await authFetch('/api/messages/conversations', {
      method: 'POST',
      body: JSON.stringify({ context_type: contextType, context_id: contextId, ...(recipientId ? { recipient_id: recipientId } : {}) }),
    }),
    'The conversation could not be opened',
  );
}

export async function sendMessage(conversationId: string, body: string) {
  return json<Message>(
    await authFetch(`/api/messages/conversations/${conversationId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    }),
    'Your message could not be sent',
  );
}

export async function markConversationRead(conversationId: string) {
  await authFetch(`/api/messages/conversations/${conversationId}/read`, { method: 'POST' });
  announceMessagesChanged();
}

export async function removeMessage(messageId: string) {
  return json<{ removed: boolean }>(await authFetch(`/api/messages/${messageId}`, { method: 'DELETE' }), 'The message could not be removed');
}

export async function reportMessage(messageId: string, reason: ReportReason, details?: string) {
  return json<{ reported: boolean }>(
    await authFetch(`/api/messages/${messageId}/report`, {
      method: 'POST',
      body: JSON.stringify({ reason, ...(details?.trim() ? { details: details.trim() } : {}) }),
    }),
    'The report could not be sent',
  );
}

export async function setBlocked(userId: string, blocked: boolean) {
  return json<{ blocked: boolean }>(
    await authFetch(`/api/messages/blocks/${userId}`, { method: blocked ? 'POST' : 'DELETE' }),
    'That could not be changed',
  );
}
