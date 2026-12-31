'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { MessageSquare } from 'lucide-react';
import { startConversation, type ContextType } from '@/lib/messages';

/** Opens (or starts) the private conversation about a course, booking or help request. */
export default function MessageButton({
  contextType,
  contextId,
  recipientId,
  label,
  compact = false,
}: {
  contextType: ContextType;
  contextId: string;
  recipientId?: string;
  label?: string;
  compact?: boolean;
}) {
  const t = useTranslations('messages');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const open = async () => {
    setBusy(true);
    setError('');
    try {
      const { id } = await startConversation(contextType, contextId, recipientId);
      router.push(`/messages/${id}`);
    } catch (e) {
      setError((e instanceof Error && e.message) || t('openFailed'));
      setBusy(false);
    }
  };

  return (
    <span style={{ display: 'inline-flex', flexDirection: 'column', gap: '0.25rem' }}>
      <button
        type="button"
        onClick={open}
        disabled={busy}
        className="btn-ghost"
        style={{
          display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
          padding: compact ? '0.35rem 0.75rem' : '0.5rem 1rem', fontSize: compact ? '0.78rem' : '0.85rem',
          borderRadius: 999, cursor: busy ? 'wait' : 'pointer',
        }}
      >
        <MessageSquare size={compact ? 13 : 15} aria-hidden="true" /> {label ?? t('message')}
      </button>
      {error && <span role="alert" style={{ color: 'var(--error)', fontSize: '0.75rem', maxWidth: 260 }}>{error}</span>}
    </span>
  );
}
