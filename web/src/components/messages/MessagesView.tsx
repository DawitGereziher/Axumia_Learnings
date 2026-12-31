'use client';

// Private messages (platform checklist part 26): conversations on the left, the open one on
// the right. On a narrow screen only one shows at a time.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { ArrowLeft, Ban, Flag, MessageSquare, Send, ShieldAlert, Trash2 } from 'lucide-react';
import PageTemplate from '@/components/PageTemplate';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/context/AuthContext';
import {
  REPORT_REASONS,
  THREAD_POLL_MS,
  getConversation,
  listConversations,
  markConversationRead,
  personName,
  removeMessage,
  reportMessage,
  sendMessage,
  setBlocked,
  type ConversationSummary,
  type ConversationThread,
  type ReportReason,
} from '@/lib/messages';

const inputStyle: React.CSSProperties = {
  width: '100%', borderRadius: 12, border: '1px solid var(--card-border)', padding: '0.6rem 0.75rem',
  background: 'var(--bg-secondary)', color: 'var(--text-primary)', font: 'inherit', fontSize: '0.9rem',
};

function useContextLabel() {
  const t = useTranslations('messages');
  const format = useFormatter();
  return (c: { context_type: string; context_title: string }) => {
    if (c.context_type === 'booking') {
      const when = c.context_title ? new Date(c.context_title) : null;
      return when && !isNaN(when.getTime())
        ? t('aboutBooking', { when: format.dateTime(when, { dateStyle: 'medium', timeStyle: 'short' }) })
        : t('aboutBookingNoTime');
    }
    if (c.context_type === 'help_request') return t('aboutHelpRequest', { title: c.context_title });
    return t('aboutCourse', { title: c.context_title });
  };
}

function ConversationList({ selected }: { selected?: string }) {
  const t = useTranslations('messages');
  const format = useFormatter();
  const label = useContextLabel();
  const [rows, setRows] = useState<ConversationSummary[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(1);
  const [error, setError] = useState(false);

  const load = useCallback(async (p = 1) => {
    setError(false);
    try {
      const res = await listConversations(p);
      setRows((prev) => (p === 1 ? res.data : [...(prev ?? []), ...res.data]));
      setHasMore(res.has_more);
      setPage(p);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load(1);
    const timer = setInterval(() => load(1), 30_000);
    return () => clearInterval(timer);
  }, [load, selected]);

  if (error && !rows) return <ErrorState body={t('loadFailed')} onRetry={() => load(1)} />;
  if (!rows) return <LoadingState />;
  if (rows.length === 0) {
    return <EmptyState title={t('emptyTitle')} body={t('emptyBody')} icon={<MessageSquare size={36} />} />;
  }
  return (
    <nav aria-label={t('conversations')}>
      <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
        {rows.map((c) => {
          const active = c.id === selected;
          return (
            <li key={c.id}>
              <Link
                href={`/messages/${c.id}`}
                aria-current={active ? 'page' : undefined}
                style={{
                  display: 'block', padding: '0.7rem 0.85rem', borderRadius: 12, textDecoration: 'none', color: 'var(--text-primary)',
                  border: `1px solid ${active ? 'var(--accent)' : 'var(--card-border)'}`, background: active ? 'var(--bg-secondary)' : 'transparent',
                }}
              >
                <span style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', alignItems: 'baseline' }}>
                  <strong style={{ fontSize: '0.9rem' }}>{personName(c.other, t('someone'))}</strong>
                  {c.last_message_at && (
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                      {format.relativeTime(new Date(c.last_message_at))}
                    </span>
                  )}
                </span>
                <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 2 }}>{label(c)}</span>
                <span style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', marginTop: 4 }}>
                  <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {c.last_message?.body == null
                      ? t('removedShort')
                      : `${c.last_message.from_me ? t('youPrefix') : ''}${c.last_message.body}`}
                  </span>
                  {c.unread > 0 && (
                    <span style={{ minWidth: 20, height: 20, borderRadius: 999, background: 'var(--accent)', color: '#fff', fontSize: '0.7rem', fontWeight: 700, lineHeight: '20px', textAlign: 'center', padding: '0 6px' }}>
                      <span className="sr-only">{t('unreadCount', { count: c.unread })}</span>
                      <span aria-hidden="true">{c.unread}</span>
                    </span>
                  )}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {hasMore && (
        <button type="button" className="btn-ghost" onClick={() => load(page + 1)} style={{ marginTop: '0.75rem', width: '100%' }}>
          {t('loadMore')}
        </button>
      )}
    </nav>
  );
}

function ReportForm({ messageId, onDone }: { messageId: string; onDone: (msg: string) => void }) {
  const t = useTranslations('messages');
  const [reason, setReason] = useState<ReportReason>('harassment');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await reportMessage(messageId, reason, details);
      onDone(t('reported'));
    } catch (err) {
      setError((err instanceof Error && err.message) || t('reportFailed'));
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginTop: '0.4rem', padding: '0.6rem', borderRadius: 10, border: '1px solid var(--card-border)' }}>
      <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>
        {t('reportReason')}
        <select value={reason} onChange={(e) => setReason(e.target.value as ReportReason)} style={{ ...inputStyle, marginTop: 4 }}>
          {REPORT_REASONS.map((r) => (
            <option key={r} value={r}>{t(`reason.${r}`)}</option>
          ))}
        </select>
      </label>
      <textarea value={details} onChange={(e) => setDetails(e.target.value)} maxLength={1000} rows={2} placeholder={t('reportDetails')} aria-label={t('reportDetails')} style={inputStyle} />
      <button type="submit" disabled={busy} className="btn-primary" style={{ alignSelf: 'flex-start', padding: '0.35rem 0.9rem', fontSize: '0.8rem' }}>{t('sendReport')}</button>
      {error && <span role="alert" style={{ color: 'var(--error)', fontSize: '0.78rem' }}>{error}</span>}
    </form>
  );
}

function Thread({ id }: { id: string }) {
  const t = useTranslations('messages');
  const format = useFormatter();
  const label = useContextLabel();
  const [thread, setThread] = useState<ConversationThread | null>(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');
  const [reporting, setReporting] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const lastCount = useRef(0);

  const load = useCallback(async () => {
    try {
      const fresh = await getConversation(id);
      // Keep older pages already loaded
      setThread((prev) => {
        if (!prev || prev.id !== fresh.id) return fresh;
        const known = new Set(fresh.messages.map((m) => m.id));
        const older = prev.messages.filter((m) => !known.has(m.id) && m.created_at < (fresh.messages[0]?.created_at ?? ''));
        return { ...fresh, has_more: older.length ? prev.has_more : fresh.has_more, messages: [...older, ...fresh.messages] };
      });
      setError('');
    } catch (e) {
      setError((e instanceof Error && e.message) || t('loadFailed'));
    }
  }, [id, t]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    markConversationRead(id).catch(() => undefined);
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        load();
        markConversationRead(id).catch(() => undefined);
      }
    }, THREAD_POLL_MS);
    return () => clearInterval(timer);
  }, [id, load]);

  useEffect(() => {
    const n = thread?.messages.length ?? 0;
    if (n > lastCount.current) bottom.current?.scrollIntoView({ block: 'end' });
    lastCount.current = n;
  }, [thread?.messages.length]);

  const older = async () => {
    if (!thread?.messages.length) return;
    const page = await getConversation(id, thread.messages[0].created_at).catch(() => null);
    if (!page) return;
    setThread((prev) => (prev ? { ...prev, has_more: page.has_more, messages: [...page.messages, ...prev.messages] } : prev));
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setSending(true);
    setError('');
    try {
      const m = await sendMessage(id, text);
      setDraft('');
      setThread((prev) => (prev ? { ...prev, messages: [...prev.messages, m] } : prev));
    } catch (err) {
      setError((err instanceof Error && err.message) || t('sendFailed'));
    } finally {
      setSending(false);
    }
  };

  const toggleBlock = async () => {
    if (!thread) return;
    const next = !thread.blocked_by_me;
    if (next && !confirm(t('blockConfirm', { name: personName(thread.other, t('someone')) }))) return;
    try {
      await setBlocked(thread.other.id, next);
      setNotice(next ? t('blocked') : t('unblocked'));
      load();
    } catch (err) {
      setError((err instanceof Error && err.message) || t('blockFailed'));
    }
  };

  const remove = async (messageId: string) => {
    if (!confirm(t('removeConfirm'))) return;
    try {
      await removeMessage(messageId);
      load();
    } catch (err) {
      setError((err instanceof Error && err.message) || t('removeFailed'));
    }
  };

  if (!thread) return error ? <ErrorState body={error} onRetry={load} /> : <LoadingState />;
  const name = personName(thread.other, t('someone'));
  const lastMine = [...thread.messages].reverse().find((m) => m.from_me && !m.removed);
  const seen = !!(lastMine && thread.other_read_at && thread.other_read_at >= lastMine.created_at);

  return (
    <section aria-label={t('conversationWith', { name })} style={{ display: 'flex', flexDirection: 'column', minHeight: 420, height: '100%' }}>
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', paddingBottom: '0.6rem', borderBottom: '1px solid var(--card-border)', flexWrap: 'wrap' }}>
        <div>
          <Link href="/messages" className="messages-back" style={{ fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <ArrowLeft size={14} aria-hidden="true" /> {t('allConversations')}
          </Link>
          <h2 style={{ margin: '0.2rem 0 0', fontSize: '1.05rem' }}>{name}</h2>
          <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-muted)' }}>{label(thread)}</p>
        </div>
        <button type="button" className="btn-ghost" onClick={toggleBlock} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.8rem', padding: '0.35rem 0.8rem', borderRadius: 999 }}>
          <Ban size={14} aria-hidden="true" /> {thread.blocked_by_me ? t('unblock') : t('block')}
        </button>
      </header>

      <p style={{ display: 'flex', gap: 6, alignItems: 'flex-start', fontSize: '0.75rem', color: 'var(--text-muted)', margin: '0.6rem 0' }}>
        <ShieldAlert size={14} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} /> {t('safetyNote')}
      </p>

      <div role="log" aria-live="polite" aria-label={t('messagesLog')} style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '0.25rem 0', maxHeight: '55vh' }}>
        {thread.has_more && (
          <button type="button" className="btn-ghost" onClick={older} style={{ alignSelf: 'center', fontSize: '0.78rem', padding: '0.3rem 0.8rem' }}>{t('olderMessages')}</button>
        )}
        {thread.messages.length === 0 && <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', textAlign: 'center' }}>{t('startHint', { name })}</p>}
        {thread.messages.map((m) => (
          <div key={m.id} style={{ alignSelf: m.from_me ? 'flex-end' : 'flex-start', maxWidth: '80%' }}>
            <div style={{
              padding: '0.55rem 0.8rem', borderRadius: 14, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: '0.9rem', lineHeight: 1.45,
              background: m.from_me ? 'var(--accent)' : 'var(--bg-secondary)',
              color: m.from_me ? '#fff' : 'var(--text-primary)',
              border: '1px solid var(--card-border)', fontStyle: m.removed ? 'italic' : 'normal', opacity: m.removed ? 0.75 : 1,
            }}>
              {m.removed ? t(m.removed === 'admin' ? 'removedByAdmin' : m.removed === 'deleted' ? 'removedDeleted' : 'removed') : m.body}
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', justifyContent: m.from_me ? 'flex-end' : 'flex-start', fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 2 }}>
              <time dateTime={m.created_at}>{format.dateTime(new Date(m.created_at), { dateStyle: 'short', timeStyle: 'short' })}</time>
              {!m.removed && m.from_me && (
                <button type="button" onClick={() => remove(m.id)} aria-label={t('remove')} title={t('remove')} style={{ background: 'none', border: 0, color: 'inherit', cursor: 'pointer', padding: 0 }}>
                  <Trash2 size={12} aria-hidden="true" />
                </button>
              )}
              {!m.removed && !m.from_me && (
                <button type="button" onClick={() => setReporting(reporting === m.id ? null : m.id)} aria-expanded={reporting === m.id} aria-label={t('report')} title={t('report')} style={{ background: 'none', border: 0, color: 'inherit', cursor: 'pointer', padding: 0 }}>
                  <Flag size={12} aria-hidden="true" />
                </button>
              )}
            </div>
            {reporting === m.id && (
              <ReportForm messageId={m.id} onDone={(msg) => { setReporting(null); setNotice(msg); }} />
            )}
          </div>
        ))}
        {seen && <p style={{ alignSelf: 'flex-end', fontSize: '0.7rem', color: 'var(--text-muted)', margin: 0 }}>{t('seen')}</p>}
        <div ref={bottom} />
      </div>

      {notice && <p role="status" style={{ fontSize: '0.8rem', color: 'var(--success)', margin: '0.4rem 0' }}>{notice}</p>}
      {error && <p role="alert" style={{ fontSize: '0.8rem', color: 'var(--error)', margin: '0.4rem 0' }}>{error}</p>}

      {thread.can_send ? (
        <form onSubmit={send} style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-end', marginTop: '0.5rem' }}>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                (e.currentTarget.form as HTMLFormElement | null)?.requestSubmit();
              }
            }}
            maxLength={4000}
            rows={2}
            placeholder={t('placeholder', { name })}
            aria-label={t('placeholder', { name })}
            style={inputStyle}
          />
          <button type="submit" className="btn-primary" disabled={sending || !draft.trim()} aria-label={t('send')} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0.6rem 1rem' }}>
            <Send size={15} aria-hidden="true" /> {t('send')}
          </button>
        </form>
      ) : (
        <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '0.5rem' }}>
          {thread.blocked_by_me ? t('youBlocked') : t('cantSend')}
        </p>
      )}
    </section>
  );
}

export default function MessagesView({ conversationId }: { conversationId?: string }) {
  const t = useTranslations('messages');
  const router = useRouter();
  const { user, isLoading } = useAuth();

  useEffect(() => {
    if (!isLoading && !user) {
      router.push(`/login?redirect=${encodeURIComponent(conversationId ? `/messages/${conversationId}` : '/messages')}`);
    }
  }, [isLoading, user, router, conversationId]);

  if (!user) return <PageTemplate><LoadingState /></PageTemplate>;

  return (
    <PageTemplate>
      <div style={{ maxWidth: 1100, margin: '0 auto', padding: '2rem 1rem 3rem' }}>
        <h1 style={{ fontSize: 'clamp(1.5rem, 3vw, 2rem)', fontWeight: 800, margin: '0 0 1rem', display: 'flex', alignItems: 'center', gap: 10 }}>
          <MessageSquare aria-hidden="true" size={26} /> {t('title')}
        </h1>
        <div className={`messages-layout${conversationId ? ' has-thread' : ''}`}>
          <div className="messages-list"><ConversationList selected={conversationId} /></div>
          <div className="messages-thread">
            {conversationId ? <Thread id={conversationId} /> : (
              <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>{t('pick')}</p>
            )}
          </div>
        </div>
      </div>
      <style>{`
        .messages-layout { display: grid; grid-template-columns: minmax(240px, 320px) 1fr; gap: 1.25rem; }
        .messages-thread { border: 1px solid var(--card-border); border-radius: 16px; padding: 1rem; min-width: 0; }
        .messages-back { display: none !important; }
        @media (max-width: 760px) {
          .messages-layout { grid-template-columns: 1fr; }
          .messages-layout.has-thread .messages-list { display: none; }
          .messages-layout:not(.has-thread) .messages-thread { display: none; }
          .messages-back { display: inline-flex !important; }
        }
      `}</style>
    </PageTemplate>
  );
}
