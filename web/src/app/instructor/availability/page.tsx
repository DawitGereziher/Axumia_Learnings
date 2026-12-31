'use client';

import React, { FormEvent, useState, useEffect, useCallback } from 'react';
import Navbar from '@/components/Navbar';
import { authFetch } from '@/lib/auth';
import { responseError } from '@/lib/http';
import { useAuth } from '@/context/AuthContext';
import Link from 'next/link';
import {
  Plus, Calendar, Clock, Trash2, CheckCircle2, AlertCircle,
  RefreshCw, Loader2, CalendarDays, ChevronRight, X,
} from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useModal } from '@/lib/useModal';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

/** Session types an instructor sets on a slot; the server prices each and caps its seats. */
const SESSION_TYPES = ['1-on-1', '1-on-many', 'group-class'] as const;
type SessionType = (typeof SESSION_TYPES)[number];
const MAX_SEATS: Record<SessionType, number> = { '1-on-1': 1, '1-on-many': 5, 'group-class': 20 };
const isSessionType = (v: unknown): v is SessionType => SESSION_TYPES.includes(v as SessionType);

function formatDate(format: ReturnType<typeof useFormatter>, iso: string) {
  return format.dateTime(new Date(iso), {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  });
}
function formatTime(format: ReturnType<typeof useFormatter>, iso: string) {
  return format.dateTime(new Date(iso), { hour: '2-digit', minute: '2-digit' });
}

export default function AvailabilityPage() {
  const ta = useTranslations('a11y');
  const format = useFormatter();
  const t = useTranslations('pages.instructorAvailability');
  const { user } = useAuth();

  // Existing slots
  const [slots, setSlots] = useState<any[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(true);
  const [listErr, setListErr] = useState('');

  // Create form
  const [showForm, setShowForm] = useState(false);
  const modalRef = useModal(!!(showForm), () => { setShowForm(false); });
  const [starts, setStarts] = useState('');
  const [ends, setEnds] = useState('');
  const [sessionType, setSessionType] = useState<SessionType>('1-on-1');
  const [seats, setSeats] = useState('');
  const [creating, setCreating] = useState(false);
  const [createMsg, setCreateMsg] = useState('');
  const [createErr, setCreateErr] = useState('');

  // Delete
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // The instructor's own slots, booked or not, with session type, seats and price (B-04)
  const fetchSlots = useCallback(async () => {
    setLoadingSlots(true);
    setListErr('');
    try {
      const res = await authFetch(`${API}/api/bookings/slots/mine`);
      if (!res.ok) {
        setListErr(await responseError(res, t('couldNotLoadSlots')));
        return;
      }
      const data = await res.json();
      setSlots(Array.isArray(data) ? data : []);
    } catch {
      setListErr(t('couldNotLoadSlots'));
    } finally { setLoadingSlots(false); }
  }, [t]);

  useEffect(() => { fetchSlots(); }, [fetchSlots]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setCreateMsg(''); setCreateErr('');

    if (new Date(ends) <= new Date(starts)) {
      setCreateErr(t('endAfterStart'));
      return;
    }
    setCreating(true);
    try {
      const res = await authFetch('/api/bookings/slots', {
        method: 'POST',
        body: JSON.stringify({
          starts_at: new Date(starts).toISOString(),
          ends_at: new Date(ends).toISOString(),
          session_type: sessionType,
          ...(sessionType !== '1-on-1' && seats ? { max_participants: Number(seats) } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || t('couldNotCreateSlot'));
      setCreateMsg(t('slotPublishedSuccessfully'));
      setStarts(''); setEnds(''); setSessionType('1-on-1'); setSeats('');
      setShowForm(false);
      fetchSlots();
    } catch (err: any) { setCreateErr(err.message); }
    finally { setCreating(false); }
  };

  const handleDelete = async (slotId: string) => {
    if (!confirm(t('deleteThisSlotAny'))) return;
    setDeletingId(slotId);
    setListErr('');
    try {
      const res = await authFetch(`/api/bookings/slots/${slotId}`, { method: 'DELETE' });
      if (!res.ok) {
        setListErr(await responseError(res, t('couldNotDeleteSlot')));
        return;
      }
      setSlots(prev => prev.filter(s => s.id !== slotId));
    } catch {
      setListErr(t('couldNotDeleteSlot'));
    } finally { setDeletingId(null); }
  };

  // Group slots by date
  const grouped = slots.reduce<Record<string, any[]>>((acc, s) => {
    const key = new Date(s.starts_at).toDateString();
    (acc[key] = acc[key] || []).push(s);
    return acc;
  }, {});

  const now = new Date();

  return (
    <main style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', background: 'var(--bg-primary)', color: 'var(--text-primary)' }}>
      <Navbar />
      <div style={{ paddingTop: 90, flex: 1 }}>

        {/* ── Header ────────────────────────────────────────────── */}
        <div style={{
          background: 'linear-gradient(180deg,rgba(16,185,129,0.08) 0%,transparent 100%)',
          borderBottom: '1px solid var(--card-border)',
          padding: '2rem 0',
        }}>
          <div className="container" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
            <div>
              <h1 style={{ fontFamily: 'Outfit,sans-serif', fontWeight: 800, fontSize: 'clamp(1.6rem,3vw,2.2rem)', margin: 0 }}>
                {t('manage')}{' '}<span style={{ color: 'var(--success)' }}>{t('availability')}</span>
              </h1>
              <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginTop: '0.35rem' }}>
                {t('setWhenStudentsCan')}
              </p>
            </div>
            <div style={{ display: 'flex', gap: '0.75rem' }}>
              <button
                onClick={() => fetchSlots()}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
                  background: 'var(--overlay-1)', border: '1px solid var(--card-border)',
                  borderRadius: 12, padding: '0.65rem 1rem', color: 'var(--text-secondary)',
                  fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer',
                }}
              >
                <RefreshCw size={14} />{' '}{t('refresh')}
              </button>
              <Link href="/instructor/bookings" style={{
                display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
                background: 'var(--overlay-1)', border: '1px solid var(--card-border)',
                borderRadius: 12, padding: '0.65rem 1rem', color: 'var(--text-secondary)',
                fontSize: '0.85rem', fontWeight: 600, textDecoration: 'none',
              }}>
                {t('viewBookings')}{' '}<ChevronRight className="flip-rtl" size={14} />
              </Link>
              <button
                onClick={() => { setShowForm(true); setCreateErr(''); setCreateMsg(''); }}
                className="btn-primary"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.65rem 1.2rem', borderRadius: 12, fontWeight: 700 }}
              >
                <Plus size={16} />{' '}{t('addSlot')}
              </button>
            </div>
          </div>
        </div>

        <div className="container" style={{ paddingTop: '2rem', paddingBottom: '5rem' }}>

          {/* Global success */}
          {createMsg && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', background: 'rgba(16,185,129,0.12)', border: '1px solid rgba(16,185,129,0.3)', color: 'var(--success)', borderRadius: 12, padding: '0.85rem 1.1rem', marginBottom: '1.5rem' }}>
              <CheckCircle2 size={18} /> {createMsg}
              <button aria-label={t('dismissMessage')} onClick={() => setCreateMsg('')} style={{ marginInlineStart: 'auto', background: 'none', border: 'none', color: 'inherit', cursor: 'pointer' }}><X size={16} /></button>
            </div>
          )}

          {listErr && (
            <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', color: 'var(--error)', borderRadius: 12, padding: '0.85rem 1.1rem', marginBottom: '1.5rem' }}>
              <AlertCircle size={18} aria-hidden="true" /> {listErr}
            </div>
          )}

          {/* ── Slots List ────────────────────────────────────── */}
          {loadingSlots ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} style={{ height: 90, borderRadius: 16, background: 'var(--overlay-1)', animation: 'pulse 1.5s infinite' }} />
              ))}
            </div>
          ) : slots.length === 0 ? (
            <div style={{
              textAlign: 'center', padding: '5rem 2rem',
              background: 'var(--card-bg)', border: '1px dashed var(--card-border)',
              borderRadius: 20,
            }}>
              <CalendarDays size={48} color="var(--text-secondary)" style={{ margin: '0 auto 1rem' }} />
              <h3 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>{t('noSlotsPublishedYet')}</h3>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', marginBottom: '1.5rem' }}>
                {t('addYourFirstAvailability')}
              </p>
              <button onClick={() => setShowForm(true)} className="btn-primary" style={{ padding: '0.65rem 1.4rem', borderRadius: 12, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                <Plus size={16} />{' '}{t('addYourFirstSlot')}
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
              {/* Stats bar */}
              <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                {[
                  { label: 'Total Slots', value: slots.length, color: 'var(--info)' },
                  { label: 'Upcoming', value: slots.filter(s => new Date(s.starts_at) > now).length, color: 'var(--success)' },
                  { label: 'Booked', value: slots.filter(s => s.booking).length, color: 'var(--warning)' },
                  { label: 'Available', value: slots.filter(s => !s.booking && new Date(s.starts_at) > now).length, color: 'var(--success)' },
                ].map(stat => (
                  <div key={stat.label} style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 14, padding: '0.85rem 1.25rem', minWidth: 110 }}>
                    <div style={{ fontSize: '1.5rem', fontWeight: 800, color: stat.color }}>{stat.value}</div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '0.15rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{stat.label}</div>
                  </div>
                ))}
              </div>

              {/* Grouped by date */}
              {Object.entries(grouped).sort(([a], [b]) => new Date(a).getTime() - new Date(b).getTime()).map(([dateStr, daySlots]) => (
                <div key={dateStr}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.75rem' }}>
                    <Calendar size={15} color="var(--info)" />
                    <span style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--info)' }}>{dateStr}</span>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>· {daySlots.length}{' '}{t('slot')}{daySlots.length !== 1 ? 's' : ''}</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '0.85rem' }}>
                    {daySlots.map((s: any) => {
                      const isPast = new Date(s.starts_at) < now;
                      const isBooked = !!s.booking || (s.current_participants ?? 0) > 0;
                      return (
                        <div key={s.id} style={{
                          background: isPast ? 'rgba(15,23,42,0.4)' : isBooked ? 'rgba(245,158,11,0.08)' : 'rgba(15,23,42,0.7)',
                          border: `1px solid ${isBooked ? 'rgba(245,158,11,0.3)' : isPast ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.08)'}`,
                          borderRadius: 14, padding: '1.1rem 1.25rem',
                          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                          opacity: isPast ? 0.55 : 1,
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                            <div style={{
                              width: 40, height: 40, borderRadius: 10, flexShrink: 0,
                              background: isBooked ? 'rgba(245,158,11,0.15)' : 'rgba(16,185,129,0.12)',
                              display: 'flex', alignItems: 'center', justifyContent: 'center',
                              color: isBooked ? 'var(--warning)' : 'var(--success)',
                            }}>
                              <Clock size={18} />
                            </div>
                            <div>
                              <div style={{ fontWeight: 700, fontSize: '0.92rem', color: 'var(--text-primary)' }}>
                                {formatTime(format, s.starts_at)} <span aria-hidden="true">→</span><span className="sr-only">–</span> {formatTime(format, s.ends_at)}
                              </div>
                              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                                {formatDate(format, s.starts_at)}
                              </div>
                              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                                {t(`type.${isSessionType(s.session_type) ? s.session_type : '1-on-1'}`)}
                                {' · '}{t('seats', { taken: s.current_participants ?? 0, max: s.max_participants ?? 1 })}
                                {s.price != null && <>{' · '}{format.number(Number(s.price), { style: 'currency', currency: 'ETB' })}</>}
                              </div>
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                            <span style={{
                              fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase',
                              padding: '0.2rem 0.6rem', borderRadius: 999,
                              background: isPast ? 'rgba(100,116,139,0.15)' : isBooked ? 'rgba(245,158,11,0.15)' : 'rgba(16,185,129,0.12)',
                              color: isPast ? 'var(--text-muted)' : isBooked ? 'var(--warning)' : 'var(--success)',
                              border: `1px solid ${isPast ? 'rgba(100,116,139,0.2)' : isBooked ? 'rgba(245,158,11,0.25)' : 'rgba(16,185,129,0.25)'}`,
                            }}>
                              {isPast ? t('past') : isBooked ? t('booked') : t('open')}
                            </span>

                            {!isBooked && !isPast && (
                              <button
                                onClick={() => handleDelete(s.id)}
                                disabled={deletingId === s.id}
                                title={t('deleteSlot')}
                                aria-label={t('deleteSlot')}
                                style={{
                                  background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.2)',
                                  borderRadius: 8, padding: '0.35rem', color: 'var(--error)',
                                  cursor: 'pointer', display: 'flex', alignItems: 'center',
                                  opacity: deletingId === s.id ? 0.5 : 1,
                                }}
                              >
                                {deletingId === s.id ? <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <Trash2 size={14} />}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ── Add Slot Modal ─────────────────────────────────── */}
      {showForm && (
        <div
          style={{ position: 'fixed', inset: 0, zIndex: 120, background: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(12px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}
          onClick={e => { if (e.target === e.currentTarget) setShowForm(false); }}
        >
          <div ref={modalRef} role="dialog" aria-modal="true" aria-labelledby="app-instructor-availability-modal-1-title" style={{
            background: 'linear-gradient(160deg,#0f172a,#0c1222)', border: '1px solid var(--card-border)',
            borderRadius: 24, padding: '2rem', maxWidth: 460, width: '100%',
            boxShadow: '0 25px 60px rgba(0,0,0,0.6)',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
              <div>
                <h3 id="app-instructor-availability-modal-1-title" style={{ fontSize: '1.2rem', fontWeight: 800, color: '#fff', margin: 0 }}>{t('addAvailabilitySlot')}</h3>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.82rem', marginTop: '0.25rem' }}>{t('studentsWillBeAble')}</p>
              </div>
              <button aria-label={ta('close')} onClick={() => setShowForm(false)} style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '1.4rem', lineHeight: 1 }}>×</button>
            </div>

            {createErr && (
              <div role="alert" style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', color: 'var(--error)', borderRadius: 10, padding: '0.75rem 1rem', fontSize: '0.85rem', marginBottom: '1.25rem' }}>
                <AlertCircle size={16} /> {createErr}
              </div>
            )}

            <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
              <div>
                <label htmlFor="instructor-availability-sessionstart" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.45rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  {t('sessionStart')}
                </label>
                <input id="instructor-availability-sessionstart"
                  type="datetime-local"
                  required
                  value={starts}
                  min={new Date().toISOString().slice(0, 16)}
                  onChange={e => setStarts(e.target.value)}
                  style={{ width: '100%', padding: '0.85rem 1rem', background: 'var(--overlay-1)', border: '1px solid var(--card-border)', borderRadius: 12, color: 'var(--text-primary)', fontSize: '0.95rem', outline: 'none', colorScheme: 'dark' }}
                />
              </div>
              <div>
                <label htmlFor="instructor-availability-sessionend" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.45rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  {t('sessionEnd')}
                </label>
                <input id="instructor-availability-sessionend"
                  type="datetime-local"
                  required
                  value={ends}
                  min={starts || new Date().toISOString().slice(0, 16)}
                  onChange={e => setEnds(e.target.value)}
                  style={{ width: '100%', padding: '0.85rem 1rem', background: 'var(--overlay-1)', border: '1px solid var(--card-border)', borderRadius: 12, color: 'var(--text-primary)', fontSize: '0.95rem', outline: 'none', colorScheme: 'dark' }}
                />
              </div>
              <div>
                <label htmlFor="instructor-availability-sessiontype" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.45rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  {t('sessionTypeLabel')}
                </label>
                <select id="instructor-availability-sessiontype"
                  value={sessionType}
                  onChange={e => { setSessionType(e.target.value as SessionType); setSeats(''); }}
                  style={{ width: '100%', padding: '0.85rem 1rem', background: 'var(--overlay-1)', border: '1px solid var(--card-border)', borderRadius: 12, color: 'var(--text-primary)', fontSize: '0.95rem', outline: 'none', colorScheme: 'dark' }}
                >
                  {SESSION_TYPES.map(st => <option key={st} value={st}>{t(`type.${st}`)}</option>)}
                </select>
              </div>
              {sessionType !== '1-on-1' && (
                <div>
                  <label htmlFor="instructor-availability-seats" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.45rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    {t('seatsLabel', { max: MAX_SEATS[sessionType] })}
                  </label>
                  <input id="instructor-availability-seats"
                    type="number"
                    min={2}
                    max={MAX_SEATS[sessionType]}
                    value={seats}
                    placeholder={String(MAX_SEATS[sessionType])}
                    onChange={e => setSeats(e.target.value)}
                    style={{ width: '100%', padding: '0.85rem 1rem', background: 'var(--overlay-1)', border: '1px solid var(--card-border)', borderRadius: 12, color: 'var(--text-primary)', fontSize: '0.95rem', outline: 'none', colorScheme: 'dark' }}
                  />
                </div>
              )}
              {starts && ends && new Date(ends) > new Date(starts) && (
                <div style={{ background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.2)', borderRadius: 10, padding: '0.65rem 0.9rem', fontSize: '0.82rem', color: 'var(--success)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Clock size={14} />
                  {t('durationMinutes', { startsGetTime: Math.round((new Date(ends).getTime() - new Date(starts).getTime()) / 60000) })}
                </div>
              )}
              <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.25rem' }}>
                <button type="button" onClick={() => setShowForm(false)} style={{ flex: 1, padding: '0.85rem', background: 'var(--overlay-1)', border: '1px solid var(--card-border)', borderRadius: 12, color: 'var(--text-secondary)', fontWeight: 600, cursor: 'pointer' }}>
                  {t('cancel')}
                </button>
                <button type="submit" disabled={creating} className="btn-primary" style={{ flex: 1, padding: '0.85rem', borderRadius: 12, fontWeight: 700, opacity: creating ? 0.7 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}>
                  {creating ? <><Loader2 size={15} style={{ animation: 'spin 1s linear infinite' }} />{' '}{t('publishing')}</> : <><Plus size={15} />{' '}{t('publishSlot')}</>}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <style>{`@keyframes spin{to{transform:rotate(360deg)}} @keyframes pulse{0%,100%{opacity:1}50%{opacity:.5}}`}</style>
    </main>
  );
}
