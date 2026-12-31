'use client';

// The AI tutor inside a course (phase B, docs/AI_TUTOR.md). Answers come from the course's own
// lessons and name the lesson they came from. The server applies the limits and safety rules;
// this panel shows what it says.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, Flag, Send, ThumbsDown, ThumbsUp, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { authFetch } from '@/lib/auth';

interface Source { lesson_id: string; title: string }
interface Msg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources?: Source[] | null;
  safety?: string;
  helpful?: boolean | null;
}
interface Status {
  enabled: boolean;
  live: boolean;
  minor_blocked: boolean;
  messages_left: number;
  messages_per_day: number;
}
interface Conversation { id: string; title: string; updated_at: string }

const bubble = (mine: boolean): React.CSSProperties => ({
  alignSelf: mine ? 'flex-end' : 'flex-start',
  maxWidth: '85%',
  padding: '0.65rem 0.85rem',
  borderRadius: 14,
  background: mine ? 'var(--overlay-1)' : 'var(--bg-surface)',
  border: '1px solid var(--card-border)',
  color: 'var(--text-primary)',
  whiteSpace: 'pre-wrap',
  lineHeight: 1.5,
  fontSize: '0.9rem',
});

const iconButton: React.CSSProperties = {
  background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer',
  padding: 4, display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.78rem',
};

export default function TutorPanel({ courseId, lessonId }: { courseId: string; lessonId: string | null }) {
  const t = useTranslations('tutor');
  const [status, setStatus] = useState<Status | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  const loadList = useCallback(async () => {
    const res = await authFetch(`/api/tutor/conversations?course_id=${courseId}`);
    if (res.ok) setConversations(await res.json());
  }, [courseId]);

  useEffect(() => {
    let live = true;
    (async () => {
      const res = await authFetch('/api/tutor/status');
      if (live && res.ok) setStatus(await res.json());
      await loadList();
    })().catch(() => undefined);
    return () => { live = false; };
  }, [loadList]);

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [messages]);

  const open = async (id: string) => {
    setError('');
    const res = await authFetch(`/api/tutor/conversations/${id}`);
    if (!res.ok) return;
    const c = await res.json();
    setConversationId(c.id);
    setMessages(c.messages);
  };

  const startNew = () => { setConversationId(null); setMessages([]); setError(''); };

  const remove = async (id: string) => {
    await authFetch(`/api/tutor/conversations/${id}`, { method: 'DELETE' });
    if (id === conversationId) startNew();
    await loadList();
  };

  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (text.length < 2 || busy) return;
    setBusy(true);
    setError('');
    setMessages((m) => [...m, { id: `local-${Date.now()}`, role: 'user', content: text }]);
    setDraft('');
    try {
      const res = await authFetch('/api/tutor/ask', {
        method: 'POST',
        body: JSON.stringify({
          course_id: courseId,
          ...(lessonId ? { lesson_id: lessonId } : {}),
          ...(conversationId ? { conversation_id: conversationId } : {}),
          message: text,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const code = body?.code as string | undefined;
        setError(code && ['AI_DAILY_LIMIT', 'AI_BUDGET_REACHED', 'TUTOR_MINOR_BLOCKED', 'AI_OFF'].includes(code)
          ? t(`error.${code}`) : t('error.FAILED'));
        setDraft(text);
        setMessages((m) => m.slice(0, -1));
        return;
      }
      setConversationId(body.conversation_id);
      setMessages((m) => [...m, body.message]);
      setStatus((s) => (s ? { ...s, messages_left: body.messages_left } : s));
      if (!conversationId) await loadList();
    } catch {
      setError(t('error.FAILED'));
      setDraft(text);
      setMessages((m) => m.slice(0, -1));
    } finally {
      setBusy(false);
    }
  };

  const rate = async (msg: Msg, helpful: boolean) => {
    setMessages((list) => list.map((m) => (m.id === msg.id ? { ...m, helpful } : m)));
    await authFetch(`/api/tutor/messages/${msg.id}/feedback`, {
      method: 'POST', body: JSON.stringify({ helpful }),
    }).catch(() => undefined);
  };

  const report = async (msg: Msg) => {
    const reason = window.prompt(t('reportPrompt'));
    if (!reason || reason.trim().length < 3) return;
    const res = await authFetch(`/api/tutor/messages/${msg.id}/feedback`, {
      method: 'POST', body: JSON.stringify({ report: reason.trim() }),
    }).catch(() => null);
    setError(res?.ok ? t('reported') : t('error.FAILED'));
  };

  if (!status) return <p style={{ padding: '2rem', color: 'var(--text-secondary)' }}>{t('loading')}</p>;
  if (!status.enabled) return <p style={{ padding: '2rem', color: 'var(--text-secondary)' }}>{t('error.AI_OFF')}</p>;
  if (status.minor_blocked) return <p style={{ padding: '2rem', color: 'var(--text-secondary)' }}>{t('error.TUTOR_MINOR_BLOCKED')}</p>;

  return (
    <section aria-label={t('title')} style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 420, padding: '1rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: '0.75rem' }}>
        <Bot aria-hidden="true" size={20} color="var(--text-secondary)" />
        <h2 style={{ margin: 0, fontSize: '1rem', color: 'var(--text-primary)' }}>{t('title')}</h2>
        <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
          {t('left', { left: status.messages_left, total: status.messages_per_day })}
        </span>
        <span style={{ flex: 1 }} />
        <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
          <span className="sr-only">{t('history')}</span>
          <select
            value={conversationId ?? ''}
            onChange={(e) => (e.target.value ? open(e.target.value) : startNew())}
            style={{ background: 'var(--bg-surface)', color: 'var(--text-primary)', border: '1px solid var(--card-border)', borderRadius: 8, padding: '0.3rem 0.5rem', maxWidth: 220 }}
          >
            <option value="">{t('newConversation')}</option>
            {conversations.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </label>
        {conversationId && (
          <button type="button" onClick={() => remove(conversationId)} style={iconButton} aria-label={t('delete')}>
            <Trash2 aria-hidden="true" size={15} />
          </button>
        )}
      </div>

      {!status.live && (
        <p style={{ margin: '0 0 0.75rem', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{t('practiceMode')}</p>
      )}

      <div aria-live="polite" style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.6rem', paddingBottom: '0.5rem' }}>
        {messages.length === 0 && (
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>{t('intro')}</p>
        )}
        {messages.map((m) => (
          <div key={m.id} style={{ display: 'flex', flexDirection: 'column', alignItems: m.role === 'user' ? 'flex-end' : 'flex-start' }}>
            <div style={bubble(m.role === 'user')}>
              {m.safety === 'hint_only' && m.role === 'assistant' && (
                <strong style={{ display: 'block', fontSize: '0.78rem', color: 'var(--warning)', marginBottom: 4 }}>{t('hintOnly')}</strong>
              )}
              {m.content}
              {m.role === 'assistant' && m.sources && m.sources.length > 0 && (
                <span style={{ display: 'block', marginTop: 6, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  {t('sources', { lessons: m.sources.map((s, i) => `[${i + 1}] ${s.title}`).join(', ') })}
                </span>
              )}
            </div>
            {m.role === 'assistant' && !m.id.startsWith('local-') && (
              <div style={{ display: 'flex', gap: 2 }}>
                <button type="button" style={{ ...iconButton, color: m.helpful === true ? 'var(--success)' : iconButton.color }} aria-pressed={m.helpful === true} aria-label={t('helpful')} onClick={() => rate(m, true)}>
                  <ThumbsUp aria-hidden="true" size={14} />
                </button>
                <button type="button" style={{ ...iconButton, color: m.helpful === false ? 'var(--error)' : iconButton.color }} aria-pressed={m.helpful === false} aria-label={t('notHelpful')} onClick={() => rate(m, false)}>
                  <ThumbsDown aria-hidden="true" size={14} />
                </button>
                <button type="button" style={iconButton} onClick={() => report(m)}>
                  <Flag aria-hidden="true" size={14} /> {t('report')}
                </button>
              </div>
            )}
          </div>
        ))}
        <div ref={endRef} />
      </div>

      {error && <p role="status" style={{ margin: '0.5rem 0', color: 'var(--warning)', fontSize: '0.85rem' }}>{error}</p>}

      <form onSubmit={ask} style={{ display: 'flex', gap: 8, marginTop: '0.5rem' }}>
        <label style={{ flex: 1 }}>
          <span className="sr-only">{t('placeholder')}</span>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void ask(e); } }}
            placeholder={t('placeholder')}
            maxLength={2000}
            rows={2}
            style={{ width: '100%', resize: 'vertical', padding: '0.6rem 0.75rem', borderRadius: 10, border: '1px solid var(--card-border)', background: 'var(--bg-surface)', color: 'var(--text-primary)', font: 'inherit' }}
          />
        </label>
        <button
          type="submit"
          disabled={busy || draft.trim().length < 2 || status.messages_left === 0}
          style={{ alignSelf: 'flex-end', display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0.6rem 0.9rem', borderRadius: 10, border: '1px solid var(--card-border)', background: 'var(--overlay-1)', color: 'var(--text-primary)', cursor: 'pointer', fontWeight: 600 }}
        >
          <Send aria-hidden="true" size={15} /> {busy ? t('thinking') : t('send')}
        </button>
      </form>
      <p style={{ margin: '0.5rem 0 0', fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{t('disclaimer')}</p>
    </section>
  );
}
