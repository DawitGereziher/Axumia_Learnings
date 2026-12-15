'use client';

import React, { useEffect, useId, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { X } from 'lucide-react';

/**
 * A modal built on the native <dialog>: the browser keeps focus inside, Escape closes it and focus
 * goes back to what opened it (WCAG 2.4.3, 2.1.2).
 */
export default function Dialog({
  open,
  onClose,
  title,
  children,
  maxWidth = 900,
  dark = false,
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  children: React.ReactNode;
  maxWidth?: number;
  dark?: boolean;
}) {
  const t = useTranslations('a11y');
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      style={{
        padding: 0, border: dark ? '1px solid rgba(255,255,255,0.15)' : '1px solid var(--card-border)',
        borderRadius: 16, width: 'calc(100% - 2rem)', maxWidth, overflow: 'hidden',
        background: dark ? '#09090b' : 'var(--card-bg)', color: dark ? '#fff' : 'var(--text-primary)',
        boxShadow: '0 24px 64px rgba(0,0,0,0.6)',
      }}
    >
      {open && (
        <>
          <div style={{
            padding: '1rem 1.5rem', borderBottom: dark ? '1px solid rgba(255,255,255,0.1)' : '1px solid var(--card-border)',
            display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem',
            background: dark ? '#1c1d1f' : 'transparent',
          }}>
            <h2 id={titleId} style={{ fontWeight: 700, fontSize: '1rem', margin: 0 }}>{title}</h2>
            <button type="button" onClick={onClose} aria-label={t('close')} style={{ background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer', padding: 4 }}>
              <X size={22} aria-hidden="true" />
            </button>
          </div>
          {children}
        </>
      )}
    </dialog>
  );
}
