'use client';

// Moves a booked session to another free time of the same instructor (checklist part 24).
// Only times of the same kind and price are offered; the instructor confirms the new time.

import React, { useEffect, useRef, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { authFetch } from '@/lib/auth';
import { responseError } from '@/lib/http';

interface Slot { id: string; starts_at: string; ends_at: string; session_type: string; price: number | string }
export interface MovableBooking {
  id: string;
  instructor_id: string;
  session_type?: string;
  price_paid?: number | string | null;
  status: string;
  reschedule_count?: number;
  slot?: { id?: string; starts_at: string; ends_at?: string };
}

export default function RescheduleDialog({
  booking,
  onDone,
  onClose,
}: {
  booking: MovableBooking;
  onDone: (message: string, slot: Slot) => void;
  onClose: () => void;
}) {
  const t = useTranslations('ui.reschedule');
  const format = useFormatter();
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [pick, setPick] = useState<string>('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    heading.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); opener?.focus?.(); };
  }, [onClose]);

  useEffect(() => {
    authFetch(`/api/bookings/slots/instructor/${booking.instructor_id}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((all: Slot[]) => {
        const price = Number(booking.price_paid ?? NaN);
        setSlots(all.filter((s) =>
          s.id !== booking.slot?.id &&
          s.session_type === (booking.session_type ?? '1-on-1') &&
          (Number.isNaN(price) || Number(s.price) === price)));
      })
      .catch(() => setSlots([]));
  }, [booking]);

  const save = async () => {
    if (!pick) return;
    setSaving(true);
    setError('');
    try {
      const res = await authFetch(`/api/bookings/${booking.id}/reschedule`, { method: 'POST', body: JSON.stringify({ slot_id: pick }) });
      if (!res.ok) { setError(await responseError(res, t('failed'))); return; }
      const slot = slots?.find((s) => s.id === pick);
      if (slot) onDone(t('done'), slot);
    } catch {
      setError(t('failed'));
    } finally {
      setSaving(false);
    }
  };

  const when = (s: Slot) => `${format.dateTime(new Date(s.starts_at), { weekday: 'short', dateStyle: 'medium', timeStyle: 'short' })} – ${format.dateTime(new Date(s.ends_at), { timeStyle: 'short' })}`;

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 300, background: 'var(--overlay-2, rgba(0,0,0,0.6))', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div role="dialog" aria-modal="true" aria-labelledby="reschedule-title" onClick={(e) => e.stopPropagation()}
        style={{ background: 'var(--card-bg)', color: 'var(--text-primary)', border: '1px solid var(--card-border)', borderRadius: 14, padding: '1.25rem', width: 'min(460px, 100%)', maxHeight: '85vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <h2 id="reschedule-title" ref={heading} tabIndex={-1} style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0 }}>{t('title')}</h2>
        <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
          {booking.status === 'confirmed' ? t('introConfirmed') : t('introPending')}
        </p>
        {slots === null ? (
          <p role="status" style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('loading')}</p>
        ) : slots.length === 0 ? (
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{t('none')}</p>
        ) : (
          <fieldset style={{ border: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <legend className="sr-only">{t('pick')}</legend>
            {slots.slice(0, 30).map((s) => (
              <label key={s.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.88rem', padding: '0.45rem 0.6rem', border: '1px solid var(--card-border)', borderRadius: 8, cursor: 'pointer', background: pick === s.id ? 'var(--overlay-2)' : 'transparent' }}>
                <input type="radio" name="reschedule-slot" value={s.id} checked={pick === s.id} onChange={() => setPick(s.id)} />
                {when(s)}
              </label>
            ))}
          </fieldset>
        )}
        {error && <p role="alert" style={{ margin: 0, color: 'var(--error)', fontSize: '0.85rem' }}>{error}</p>}
        <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
          <button type="button" className="btn-ghost" onClick={onClose}>{t('cancel')}</button>
          <button type="button" className="btn-primary" disabled={!pick || saving} onClick={save}>{saving ? t('saving') : t('confirm')}</button>
        </div>
      </div>
    </div>
  );
}

/** Saves the session's calendar file; the API checks the person is in the session. */
export async function downloadCalendarFile(bookingId: string): Promise<boolean> {
  const res = await authFetch(`/api/bookings/${bookingId}/calendar.ics`);
  if (!res.ok) return false;
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'axumia-session.ics';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(a.href);
  return true;
}
