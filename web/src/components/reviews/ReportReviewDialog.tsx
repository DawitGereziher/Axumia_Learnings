'use client';

// Asks why a review is being reported (checklist part 22), so moderators get a reason they can act on.

import React, { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';

export const REPORT_REASONS = ['spam', 'offensive', 'fake', 'off_topic', 'personal_info', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export default function ReportReviewDialog({
  onSubmit,
  onClose,
}: {
  onSubmit: (reason: ReportReason, description: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const t = useTranslations('ui.reportReview');
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [description, setDescription] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const first = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); opener?.focus?.(); };
  }, [onClose]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason) { setError(t('pickReason')); return; }
    setSending(true);
    setError('');
    const problem = await onSubmit(reason, description.trim());
    setSending(false);
    if (problem) setError(problem);
  };

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 300, background: 'var(--overlay-2, rgba(0,0,0,0.6))', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-review-title"
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
        style={{ background: 'var(--card-bg)', color: 'var(--text-primary)', border: '1px solid var(--card-border)', borderRadius: 14, padding: '1.25rem', width: 'min(440px, 100%)', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}
      >
        <h2 id="report-review-title" style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0 }}>{t('title')}</h2>
        <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{t('intro')}</p>
        <fieldset style={{ border: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
          <legend className="sr-only">{t('reasonLegend')}</legend>
          {REPORT_REASONS.map((r, i) => (
            <label key={r} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.9rem', cursor: 'pointer' }}>
              <input ref={i === 0 ? first : undefined} type="radio" name="report-reason" value={r} checked={reason === r} onChange={() => setReason(r)} />
              {t(`reasons.${r}`)}
            </label>
          ))}
        </fieldset>
        <label style={{ fontSize: '0.85rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {t('details')}
          <textarea className="input-field" rows={3} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        {error && <p role="alert" style={{ margin: 0, color: 'var(--error)', fontSize: '0.85rem' }}>{error}</p>}
        <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
          <button type="button" className="btn-ghost" onClick={onClose}>{t('cancel')}</button>
          <button type="submit" className="btn-primary" disabled={sending}>{sending ? t('sending') : t('send')}</button>
        </div>
      </form>
    </div>
  );
}
