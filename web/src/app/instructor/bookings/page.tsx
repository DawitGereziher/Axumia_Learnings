'use client';

import React, { useEffect, useState } from 'react';
import Navbar from '@/components/Navbar';
import { authFetch } from '@/lib/auth';
import { responseError } from '@/lib/http';
import { downloadCalendarFile } from '@/components/bookings/RescheduleDialog';
import MessageButton from '@/components/messages/MessageButton';
import Link from 'next/link';
import {
  Calendar, Clock, CheckCircle2, XCircle, AlertCircle,
  Video, Plus, RefreshCw, Loader2, User, MessageSquare,
} from 'lucide-react';
import { useTranslations, useFormatter } from 'next-intl';

// Every booking status the API uses (B-13)
type BookingStatus = 'awaiting_payment' | 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'no_show';

const STATUS_META: Record<BookingStatus, { color: string; bg: string }> = {
  awaiting_payment: { color: 'var(--info)', bg: 'rgba(167,139,250,0.12)' },
  pending:          { color: 'var(--warning)', bg: 'rgba(245,158,11,0.12)' },
  confirmed:        { color: 'var(--success)', bg: 'rgba(16,185,129,0.12)' },
  completed:        { color: 'var(--info)', bg: 'rgba(56,189,248,0.12)' },
  cancelled:        { color: 'var(--error)', bg: 'rgba(239,68,68,0.12)'  },
  no_show:          { color: 'var(--text-secondary)', bg: 'rgba(100,116,139,0.12)' },
};

type Tab = 'all' | BookingStatus;

const TABS: Tab[] = ['all', 'pending', 'confirmed', 'completed', 'cancelled', 'no_show', 'awaiting_payment'];

export default function InstructorBookingsPage() {
  const tr = useTranslations('pages.instructorBookings');
  const [items, setItems] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>('all');

  const fetchBookings = () => {
    setLoading(true);
    authFetch('/api/bookings/instructor/mine')
      .then(async r => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.message || tr('unableToLoadBookings'));
        return d;
      })
      .then(setItems)
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchBookings(); }, []);

  const filtered = tab === 'all' ? items : items.filter(b => b.status === tab);

  const counts: Record<Tab, number> = Object.fromEntries(
    TABS.map((id) => [id, id === 'all' ? items.length : items.filter(b => b.status === id).length]),
  ) as Record<Tab, number>;

  return (
    <main style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', background: 'var(--bg-primary)', color: 'var(--text-primary)' }}>
      <Navbar />
      <div style={{ paddingTop: 90, flex: 1 }}>

        {/* ── Header ────────────────────────────────────────── */}
        <div style={{
          background: 'linear-gradient(180deg,rgba(99,102,241,0.08) 0%,transparent 100%)',
          borderBottom: '1px solid var(--card-border)',
          padding: '2rem 0',
        }}>
          <div className="container" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
            <div>
              <h1 style={{ fontFamily: 'Outfit,sans-serif', fontWeight: 800, fontSize: 'clamp(1.6rem,3vw,2.2rem)', margin: 0 }}>
                {tr('session')}{' '}<span style={{ color: 'var(--info)' }}>{tr('bookings')}</span>
              </h1>
              <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginTop: '0.35rem' }}>
                {tr('reviewAndManageStudent')}
              </p>
            </div>
            <div style={{ display: 'flex', gap: '0.75rem' }}>
              <button
                onClick={fetchBookings}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', background: 'var(--overlay-1)', border: '1px solid var(--card-border)', borderRadius: 12, padding: '0.65rem 1rem', color: 'var(--text-secondary)', fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer' }}
              >
                <RefreshCw size={14} />{' '}{tr('refresh')}
              </button>
              <Link href="/instructor/availability" className="btn-primary" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.65rem 1.2rem', borderRadius: 12, fontWeight: 700, textDecoration: 'none' }}>
                <Plus size={16} />{' '}{tr('addSlots')}
              </Link>
            </div>
          </div>
        </div>

        <div className="container" style={{ paddingTop: '2rem', paddingBottom: '5rem' }}>

          {error && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', color: 'var(--error)', borderRadius: 12, padding: '0.85rem 1.1rem', marginBottom: '1.5rem' }}>
              <AlertCircle size={18} /> {error}
            </div>
          )}

          {/* ── Tab Filter ────────────────────────────────── */}
          <div style={{ display: 'flex', gap: '0.4rem', marginBottom: '1.75rem', background: 'var(--card-bg)', border: '1px solid var(--card-border)', padding: 4, borderRadius: 14, width: 'fit-content' }}>
            {TABS.map(id => ({ id, label: tr(`status.${id}`) })).map(t => (
              <button
                key={t.id}
                type="button"
                aria-pressed={tab === t.id}
                onClick={() => setTab(t.id)}
                style={{
                  padding: '0.5rem 1.1rem', borderRadius: 10, border: 'none',
                  fontSize: '0.85rem', fontWeight: tab === t.id ? 700 : 500,
                  background: tab === t.id ? '#4f46e5' : 'transparent',
                  color: tab === t.id ? '#fff' : 'var(--text-muted)',
                  cursor: 'pointer', transition: 'all 0.15s',
                  display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
                }}
              >
                {t.label}
                <span style={{
                  fontSize: '0.72rem', fontWeight: 700,
                  background: tab === t.id ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.06)',
                  borderRadius: 999, padding: '0.1rem 0.45rem',
                }}>
                  {counts[t.id] ?? 0}
                </span>
              </button>
            ))}
          </div>

          {/* ── List ─────────────────────────────────────── */}
          {loading ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} style={{ height: 110, borderRadius: 16, background: 'var(--overlay-1)', animation: 'pulse 1.5s infinite' }} />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '4rem 2rem', background: 'var(--card-bg)', border: '1px dashed var(--card-border)', borderRadius: 20 }}>
              <Calendar size={44} color="var(--text-secondary)" style={{ margin: '0 auto 1rem' }} />
              <h3 style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.4rem' }}>
                {tab === 'all' ? tr('noBookingsYet') : tr('noBookings', { tab: tr(`status.${tab}`) })}
              </h3>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                {tab === 'all' ? tr('publishAvailabilitySlotsSo') : tr('switchToAllTo')}
              </p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {filtered.map(b => (
                <BookingCard
                  key={b.id}
                  booking={b}
                  onUpdated={updated => setItems(prev => prev.map(i => i.id === updated.id ? { ...i, ...updated } : i))}
                  onCancelled={id => setItems(prev => prev.map(i => i.id === id ? { ...i, status: 'cancelled' } : i))}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}} @keyframes pulse{0%,100%{opacity:1}50%{opacity:.5}}`}</style>
    </main>
  );
}

// ── Booking Card ───────────────────────────────────────────────────────────────
function BookingCard({ booking, onUpdated, onCancelled }: {
  booking: any;
  onUpdated: (b: any) => void;
  onCancelled: (id: string) => void;
}) {
  const format = useFormatter();
  const t = useTranslations('pages.instructorBookings');
  const [link, setLink] = useState(booking.meeting_link || '');
  const [saving, setSaving] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');

  const meta = STATUS_META[booking.status as BookingStatus] ?? STATUS_META.pending;
  const studentName = `${booking.student?.first_name || ''} ${booking.student?.last_name || ''}`.trim() || t('student');
  const scheduledAt = booking.slot?.starts_at
    ? format.dateTime(new Date(booking.slot.starts_at), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : t('unscheduled');

  const confirm = async () => {
    if (!link.trim()) { setErr(t('pasteLinkFirst')); return; }
    setSaving(true); setErr('');
    try {
      const r = await authFetch(`/api/bookings/${booking.id}/confirm`, {
        method: 'PATCH',
        body: JSON.stringify({ meetingLink: link }),
      });
      if (!r.ok) throw new Error(await responseError(r, t('failedToConfirm')));
      const d = await r.json();
      onUpdated(d);
    } catch (e: any) { setErr(e.message); }
    finally { setSaving(false); }
  };

  const cancel = async () => {
    if (!window.confirm(t('cancelThisSessionWith', { studentName: studentName ?? '' }))) return;
    setCancelling(true); setErr('');
    try {
      // Declining a pending booking refunds the student (B-05)
      const r = await authFetch(`/api/bookings/${booking.id}/reject`, {
        method: 'PATCH',
        body: JSON.stringify(reason.trim() ? { reason: reason.trim() } : {}),
      });
      if (!r.ok) throw new Error(await responseError(r, t('couldNotCancel')));
      onCancelled(booking.id);
    } catch (e: any) { setErr(e.message); }
    finally { setCancelling(false); }
  };

  return (
    <article style={{
      background: 'var(--card-bg)', border: '1px solid var(--card-border)',
      borderRadius: 18, padding: '1.5rem',
      display: 'flex', flexDirection: 'column', gap: '1rem',
    }}>
      {/* Top row */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
          <div style={{
            width: 42, height: 42, borderRadius: '50%', flexShrink: 0,
            background: 'linear-gradient(135deg, #0c3b2e 0%, #15805a 100%)',
            border: '2px solid rgba(253, 224, 71, 0.4)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: '1rem', fontWeight: 700, color: '#fde047',
          }}>
            {booking.student?.first_name?.[0]?.toUpperCase() || <User size={18} />}
          </div>
          <div>
            <div style={{ fontWeight: 700, fontSize: '1rem', color: 'var(--text-primary)' }}>{studentName}</div>
            <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>{booking.student?.email}</div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.82rem', color: 'var(--highlight-text)', background: 'rgba(253,224,71,0.1)', border: '1px solid rgba(253,224,71,0.2)', borderRadius: 8, padding: '0.3rem 0.7rem' }}>
            <Calendar size={13} /> {scheduledAt}
          </div>
          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
            background: meta.bg, color: meta.color,
            border: `1px solid ${meta.color}40`,
            borderRadius: 999, padding: '0.3rem 0.8rem',
            fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase',
          }}>
            {t(`status.${(booking.status in STATUS_META ? booking.status : 'pending') as BookingStatus}`)}
          </span>
        </div>
      </div>

      {/* Session notes */}
      {booking.notes && (
        <div style={{ display: 'flex', gap: '0.5rem', background: 'var(--overlay-1)', border: '1px solid var(--card-border)', borderRadius: 10, padding: '0.75rem 1rem' }}>
          <MessageSquare size={14} color="var(--text-muted)" style={{ flexShrink: 0, marginTop: 2 }} />
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.82rem', margin: 0, lineHeight: 1.5 }}>{booking.notes}</p>
        </div>
      )}

      {err && <p role="alert" style={{ color: 'var(--error)', fontSize: '0.83rem', margin: 0 }}>{err}</p>}

      {/* Actions for PENDING */}
      {booking.status === 'pending' && (
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', paddingTop: '0.25rem' }}>
          <input aria-label={t('pasteGoogleMeetOr')}
            className="input-field"
            placeholder={t('pasteGoogleMeetOr')}
            value={link}
            onChange={e => setLink(e.target.value)}
            style={{ flex: 1, minWidth: 220 }}
          />
          <button
            type="button"
            onClick={confirm}
            disabled={saving || !link.trim()}
            className="btn-primary"
            style={{ whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.65rem 1.1rem', borderRadius: 12, fontWeight: 700, opacity: saving || !link.trim() ? 0.6 : 1 }}
          >
            {saving ? <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <CheckCircle2 size={14} />}
            {saving ? t('confirming') : t('confirmSession')}
          </button>
          <input aria-label={t('declineReason')}
            className="input-field"
            placeholder={t('declineReason')}
            value={reason}
            maxLength={500}
            onChange={e => setReason(e.target.value)}
            style={{ flexBasis: '100%' }}
          />
          <button
            type="button"
            onClick={cancel}
            disabled={cancelling}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
              background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.25)',
              color: 'var(--error)', borderRadius: 12, padding: '0.65rem 1.1rem',
              fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer', whiteSpace: 'nowrap',
              opacity: cancelling ? 0.6 : 1,
            }}
          >
            {cancelling ? <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <XCircle size={14} />}
            {t('decline')}
          </button>
        </div>
      )}

      {/* Meeting link for CONFIRMED */}
      {booking.status === 'confirmed' && booking.meeting_link && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(16,185,129,0.07)', border: '1px solid rgba(16,185,129,0.2)', borderRadius: 12, padding: '0.75rem 1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--success)', fontSize: '0.83rem', fontWeight: 600 }}>
            <Video size={15} />{' '}{t('sessionConfirmed')}
          </div>
          <a href={booking.meeting_link} target="_blank" rel="noreferrer" style={{
            display: 'inline-flex', alignItems: 'center', gap: '0.35rem',
            background: 'rgba(16,185,129,0.15)', border: '1px solid rgba(16,185,129,0.3)',
            color: 'var(--success)', borderRadius: 10, padding: '0.4rem 0.9rem',
            fontSize: '0.82rem', fontWeight: 700, textDecoration: 'none',
          }}>
            {t('joinMeeting')}
          </a>
        </div>
      )}

      {/* Moved sessions and the calendar file (part 24) */}
      {(booking.status === 'pending' || booking.status === 'confirmed') && (
        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap', fontSize: '0.8rem' }}>
          {(booking.reschedule_count ?? 0) > 0 && booking.status === 'pending' && (
            <span style={{ color: 'var(--warning)', fontWeight: 600 }}>{t('movedByStudent')}</span>
          )}
          <MessageButton contextType="booking" contextId={booking.id} label={t('messageStudent')} compact />
          <button
            type="button"
            className="btn-ghost"
            onClick={() => { void downloadCalendarFile(booking.id); }}
            style={{ padding: '0.35rem 0.75rem', fontSize: '0.8rem', borderRadius: 8 }}
          >
            {t('addToCalendar')}
          </button>
        </div>
      )}
    </article>
  );
}
