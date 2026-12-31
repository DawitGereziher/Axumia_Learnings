'use client';

import React, { useEffect, useState } from 'react';
import { authFetch, hasSession } from '@/lib/auth';
import { useParams, useRouter } from 'next/navigation';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import Link from 'next/link';
import { useTranslations, useFormatter } from 'next-intl';
import { initiateUnifiedCheckout } from '@/lib/checkout';
import {
  User,
  Users,
  GraduationCap,
  Calendar,
  Clock,
  CheckCircle2,
  AlertCircle,
  Star,
  ArrowLeft,
  Sparkles,
  CreditCard,
} from 'lucide-react';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

const getFullUrl = (url?: string | null) => {
  if (!url) return null;
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('blob:')) {
    return url;
  }
  const domain = process.env.NEXT_PUBLIC_R2_PUBLIC_DOMAIN || 'https://pub-690cc2b08ff243269c59174e79778c39.r2.dev';
  return `${domain.replace(/\/+$/, '')}/${url.replace(/^\/+/, '')}`;
};

export default function BookInstructorSessionPage() {
  const tr = useTranslations('pages.bookSessionId');
  const format = useFormatter();
  const { id } = useParams(); // instructor user_id or profile id
  const router = useRouter();
  const t = useTranslations();

  const [instructor, setInstructor] = useState<any>(null);
  const [slots, setSlots] = useState<any[]>([]);
  const [selectedSlotId, setSelectedSlotId] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!id) return;
    fetchInstructorData();
  }, [id]);

  const fetchInstructorData = async () => {
    try {
      setLoading(true);
      // 1. Fetch instructor details
      const resInst = await authFetch(`${API}/api/users/instructors/${id}`);
      const dataInst = resInst.ok ? await resInst.json().catch(() => null) : null;

      let profile = dataInst?.data || dataInst;
      // If fetching by user_id failed or returned array, find matching profile
      if (!profile || !profile.id) {
        const resAll = await authFetch(`${API}/api/users/instructors`);
        const dataAll = await resAll.json();
        profile = (dataAll.data || []).find((i: any) => i.user_id === id || i.id === id);
      }

      setInstructor(profile);

      if (profile?.id) {
        // 2. Fetch available slots
        const resSlots = await authFetch(`${API}/api/bookings/slots/instructor/${profile.id}`);
        if (!resSlots.ok) {
          setError(tr('failedToLoadSlots'));
        } else {
          const slotsData = await resSlots.json();
          setSlots(Array.isArray(slotsData) ? slotsData : []);
          if (Array.isArray(slotsData) && slotsData.length > 0) {
            setSelectedSlotId(slotsData[0].id);
          }
        }
      }
    } catch {
      setError(tr('failedToLoadInstructor'));
    } finally {
      setLoading(false);
    }
  };

  const baseRate = Number(instructor?.hourly_rate || 500);

  // The instructor sets each slot's session type, and the server prices it (B-01/B-13).
  type SessionType = '1-on-1' | '1-on-many' | 'group-class';
  const selectedSlot = slots.find((s: any) => s.id === selectedSlotId);
  const sessionType: SessionType = (['1-on-1', '1-on-many', 'group-class'].includes(selectedSlot?.session_type)
    ? selectedSlot.session_type
    : '1-on-1') as SessionType;
  /** Picking a format picks the first open slot of that format. */
  const setSessionType = (type: SessionType) => {
    const first = slots.find((s) => (s.session_type ?? '1-on-1') === type);
    if (first) setSelectedSlotId(first.id);
    else setError(tr('noSlotsOfType'));
  };

  // Pricing multipliers
  const getMultiplier = () => {
    if (sessionType === '1-on-many') return 0.6;
    if (sessionType === 'group-class') return 0.4;
    return 1.0;
  };

  const calculatedPrice = selectedSlot?.price != null ? Number(selectedSlot.price) : Math.round(baseRate * getMultiplier());

  const handleBooking = async () => {
    if (!selectedSlotId) {
      setError(tr('pleaseSelectAnAvailable'));
      return;
    }

    const signedIn = hasSession();
    if (!signedIn) {
      router.push(`/login?redirect=/book-session/${id}`);
      return;
    }

    setSubmitting(true);
    setError('');

    try {
      // Step 1: Request Booking (Backend locks slot and initiates Chapa checkout)
      const reqRes = await authFetch(`${API}/api/bookings/request/${selectedSlotId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ notes }),
      });

      if (!reqRes.ok) {
        const errData = await reqRes.json();
        throw new Error(errData.message || tr('failedToRequestSession'));
      }

      const bookingRes = await reqRes.json();
      const checkoutUrl = bookingRes.checkoutUrl;
      const booking = bookingRes.booking || bookingRes;

      if (checkoutUrl) {
        window.location.href = checkoutUrl;
        return;
      }

      // Step 2: Fallback to unified checkout orchestrator
      if (booking?.id) {
        await initiateUnifiedCheckout({
          entityType: 'booking',
          entityId: booking.id,
          onSuccess: (res) => {
            if (res.checkoutUrl) window.location.href = res.checkoutUrl;
          },
          onError: (err) => {
            setError(err.message);
          },
        });
      } else {
        router.push(`/dashboard?booking_success=${booking?.id || 'true'}`);
      }
    } catch (err: any) {
      setError(err.message || tr('anErrorOccurredDuring'));
    } finally {
      setSubmitting(false);
    }
  };

  const avatarUrl = getFullUrl(instructor?.profile_image || instructor?.user?.image);

  return (
    <main style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', background: 'var(--bg-primary)' }}>
      <Navbar />

      <div style={{ paddingTop: '80px', flex: 1, paddingBottom: '4rem' }}>
        {/* Header section */}
        <div style={{ background: 'linear-gradient(180deg, rgba(12,59,46,0.18) 0%, transparent 100%)', padding: '2.5rem clamp(1.5rem, 3.5vw, 4rem) 1.5rem', borderBottom: '1px solid var(--card-border)' }}>
          <div style={{ width: '100%' }}>
            <Link href="/book-session" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', color: 'var(--highlight-text)', fontSize: '0.9rem', marginBottom: '1rem', textDecoration: 'none', fontWeight: 500 }}>
              <ArrowLeft className="flip-rtl" size={16} />{' '}{tr('backToAllInstructors')}
            </Link>

            {loading ? (
              <div className="skeleton" style={{ height: 80, borderRadius: 12 }} />
            ) : instructor ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', flexWrap: 'wrap' }}>
                <div style={{
                  width: 64, height: 64, borderRadius: '50%', flexShrink: 0,
                  background: avatarUrl ? 'transparent' : 'linear-gradient(135deg, #0c3b2e 0%, #15805a 100%)',
                  border: avatarUrl ? 'none' : '2px solid rgba(253, 224, 71, 0.4)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: '1.5rem', fontWeight: 700, color: 'var(--highlight-text)', overflow: 'hidden',
                }}>
                  {avatarUrl ? (
                    <img src={avatarUrl} alt={instructor.user?.first_name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    instructor.user?.first_name?.[0] || 'I'
                  )}
                </div>

                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <h1 style={{ fontFamily: 'Outfit, sans-serif', fontSize: '1.75rem', fontWeight: 800 }}>
                      {tr('bookASessionWith')}{' '}
                      <span style={{ position: 'relative', display: 'inline-block', color: 'var(--highlight-text)' }}>
                        {instructor.user?.first_name} {instructor.user?.last_name}.
                        <svg style={{ position: 'absolute', bottom: -6, insetInlineStart: 0, width: '100%', height: 10 }} viewBox="0 0 100 20" preserveAspectRatio="none">
                          <path d="M0 15 Q50 0 100 15" stroke="#fde047" strokeWidth="3.5" fill="none" strokeLinecap="round" />
                        </svg>
                      </span>
                    </h1>
                    <span className="badge badge-accent" style={{ fontSize: '0.75rem', background: 'rgba(34,197,94,0.15)', color: 'var(--success)', border: '1px solid rgba(34,197,94,0.3)' }}>{tr('verifiedInstructor')}</span>
                  </div>
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem', marginTop: '0.25rem' }}>
                    {instructor.headline || tr('expertEducatorTutor')}
                  </p>
                </div>

                <div style={{ textAlign: 'end' }}>
                  {instructor?.avg_rating ? (
                    <div style={{ color: 'var(--highlight-text)', fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '0.25rem', justifyContent: 'flex-end', marginBottom: '0.25rem' }}>
                      <Star size={16} fill="#fde047" color="var(--highlight-text)" /> {Number(instructor.avg_rating).toFixed(1)}
                      {instructor.total_students > 0 && <span style={{ color: 'var(--text-secondary)', fontWeight: 400 }}>{tr('students', { totalStudents: instructor.total_students ?? '' })}</span>}
                    </div>
                  ) : (
                    <div style={{ color: 'var(--text-muted)', fontSize: '0.82rem', marginBottom: '0.25rem' }}>{tr('newInstructor')}</div>
                  )}
                  <div style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--highlight-text)' }}>
                    {baseRate} ETB <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 400 }}>{tr('baseRateHr')}</span>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>

        {/* Form Container */}
        <div style={{ width: '100%', padding: '2rem clamp(1.5rem, 3.5vw, 4rem) 0' }}>
          {error && (
            <div style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.2)', padding: '1rem 1.25rem', borderRadius: 12, color: 'var(--error)', marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <AlertCircle size={18} /> {error}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '2rem' }}>
            {/* Left Column: Options & Slot Selector */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.75rem' }}>
              
              {/* Step 1: Choose Session Type */}
              <div className="card" style={{ padding: '1.5rem' }}>
                <h3 style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '0.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Sparkles size={18} color="var(--highlight-text)" />{' '}{tr('n1SelectSessionFormat')}
                </h3>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '1.25rem' }}>
                  {tr('chooseTheLearningEnvironment')}
                </p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                  {/* Option A: 1-on-1 */}
                  <div role="button" aria-pressed={sessionType === '1-on-1'} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
                    onClick={() => setSessionType('1-on-1')}
                    style={{
                      border: sessionType === '1-on-1' ? '2px solid #22c55e' : '1px solid var(--card-border)',
                      background: sessionType === '1-on-1' ? 'rgba(34,197,94,0.08)' : 'var(--bg-secondary)',
                      borderRadius: 12,
                      padding: '1rem 1.25rem',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '0.85rem',
                    }}
                  >
                    <div style={{ padding: '0.5rem', borderRadius: 8, background: sessionType === '1-on-1' ? '#0c3b2e' : 'rgba(255,255,255,0.06)', color: sessionType === '1-on-1' ? '#fde047' : '#fff' }}>
                      <User size={20} />
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.2rem' }}>
                        <span style={{ fontWeight: 600, fontSize: '0.95rem' }}>{tr('n1On1Private')}</span>
                        <span className="badge badge-accent" style={{ fontSize: '0.7rem', background: 'rgba(253,224,71,0.15)', color: 'var(--highlight-text)' }}>{tr('standardRate')}</span>
                      </div>
                      <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: 0 }}>
                        {tr('dedicated1On1')}
                      </p>
                      <div style={{ marginTop: '0.5rem', fontSize: '0.85rem', fontWeight: 700, color: 'var(--highlight-text)' }}>
                        {baseRate} ETB <span style={{ fontWeight: 400, color: 'var(--text-secondary)' }}>{tr('hour')}</span>
                      </div>
                    </div>
                  </div>

                  {/* Option B: 1-on-Many */}
                  <div role="button" aria-pressed={sessionType === '1-on-many'} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
                    onClick={() => setSessionType('1-on-many')}
                    style={{
                      border: sessionType === '1-on-many' ? '2px solid #22c55e' : '1px solid var(--card-border)',
                      background: sessionType === '1-on-many' ? 'rgba(34,197,94,0.08)' : 'var(--bg-secondary)',
                      borderRadius: 12,
                      padding: '1rem 1.25rem',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '0.85rem',
                    }}
                  >
                    <div style={{ padding: '0.5rem', borderRadius: 8, background: sessionType === '1-on-many' ? '#0c3b2e' : 'rgba(255,255,255,0.06)', color: sessionType === '1-on-many' ? '#fde047' : '#fff' }}>
                      <Users size={20} />
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.2rem' }}>
                        <span style={{ fontWeight: 600, fontSize: '0.95rem' }}>{tr('n1OnManySmall')}</span>
                        <span style={{ background: 'rgba(34,197,94,0.15)', color: 'var(--success)', fontSize: '0.7rem', padding: '0.15rem 0.5rem', borderRadius: 999, fontWeight: 600 }}>{tr('save40')}</span>
                      </div>
                      <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: 0 }}>
                        {tr('collaborativeWorkshopWith2')}
                      </p>
                      <div style={{ marginTop: '0.5rem', fontSize: '0.85rem', fontWeight: 700, color: 'var(--success)' }}>
                        {Math.round(baseRate * 0.6)} ETB <span style={{ fontWeight: 400, color: 'var(--text-secondary)' }}>{tr('student40Discount')}</span>
                      </div>
                    </div>
                  </div>

                  {/* Option C: Group Class */}
                  <div role="button" aria-pressed={sessionType === 'group-class'} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
                    onClick={() => setSessionType('group-class')}
                    style={{
                      border: sessionType === 'group-class' ? '2px solid #22c55e' : '1px solid var(--card-border)',
                      background: sessionType === 'group-class' ? 'rgba(34,197,94,0.08)' : 'var(--bg-secondary)',
                      borderRadius: 12,
                      padding: '1rem 1.25rem',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '0.85rem',
                    }}
                  >
                    <div style={{ padding: '0.5rem', borderRadius: 8, background: sessionType === 'group-class' ? '#0c3b2e' : 'rgba(255,255,255,0.06)', color: sessionType === 'group-class' ? '#fde047' : '#fff' }}>
                      <GraduationCap size={20} />
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.2rem' }}>
                        <span style={{ fontWeight: 600, fontSize: '0.95rem' }}>{tr('groupClassMasterclass')}</span>
                        <span style={{ background: 'rgba(253,224,71,0.15)', color: 'var(--highlight-text)', fontSize: '0.7rem', padding: '0.15rem 0.5rem', borderRadius: 999, fontWeight: 600 }}>{tr('save60')}</span>
                      </div>
                      <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: 0 }}>
                        {tr('interactiveWebinarStyleMasterclass')}
                      </p>
                      <div style={{ marginTop: '0.5rem', fontSize: '0.85rem', fontWeight: 700, color: 'var(--highlight-text)' }}>
                        {Math.round(baseRate * 0.4)} ETB <span style={{ fontWeight: 400, color: 'var(--text-secondary)' }}>{tr('student60Discount')}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Step 2: Select Date & Slot */}
              <div className="card" style={{ padding: '1.5rem' }}>
                <h3 style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '0.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Calendar size={18} color="var(--highlight-text)" />{' '}{tr('n2PickAvailableDate')}
                </h3>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '1rem' }}>
                  {tr('selectAnOpenTime')}
                </p>

                {slots.length === 0 ? (
                  <div style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--text-muted)', background: 'var(--bg-secondary)', borderRadius: 10 }}>
                    {tr('noUpcomingOpenSlots')}
                  </div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '0.75rem' }}>
                    {slots.map((s: any) => {
                      const startDate = new Date(s.starts_at);
                      const isSelected = selectedSlotId === s.id;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => setSelectedSlotId(s.id)}
                          style={{
                            border: isSelected ? '2px solid #22c55e' : '1px solid var(--card-border)',
                            background: isSelected ? 'rgba(34,197,94,0.15)' : 'var(--bg-secondary)',
                            color: isSelected ? '#fff' : 'inherit',
                            padding: '0.75rem 1rem',
                            borderRadius: 10,
                            textAlign: 'start',
                            cursor: 'pointer',
                            transition: 'all 0.15s ease',
                          }}
                        >
                          <div style={{ fontWeight: 600, fontSize: '0.88rem' }}>
                            {format.dateTime(new Date(startDate), { weekday: 'short', month: 'short', day: 'numeric' })}
                          </div>
                          <div style={{ fontSize: '0.8rem', color: isSelected ? 'var(--highlight-text)' : 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '0.25rem', marginTop: '0.25rem' }}>
                            <Clock size={12} />
                            {format.dateTime(new Date(startDate), { hour: '2-digit', minute: '2-digit' })}
                          </div>
                          <div style={{ fontSize: '0.75rem', color: isSelected ? 'var(--highlight-text)' : 'var(--text-secondary)', marginTop: '0.2rem' }}>
                            {tr(`slotType.${['1-on-many', 'group-class'].includes(s.session_type) ? s.session_type : '1-on-1'}`)}
                            {s.price != null ? ` · ${format.number(Number(s.price), { style: 'currency', currency: 'ETB' })}` : ''}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Step 3: Session Topics & Goal */}
              <div className="card" style={{ padding: '1.5rem' }}>
                <h3 id="session-id-n3topicslearninggoals-label" style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '0.5rem' }}>
                  {tr('n3TopicsLearningGoals')}
                </h3>
                <textarea aria-labelledby="session-id-n3topicslearninggoals-label"
                  className="input-field"
                  rows={3}
                  placeholder={tr('eGHelpWith')}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  style={{ width: '100%', resize: 'vertical' }}
                />
              </div>

            </div>

            {/* Right Column: Order Summary Card */}
            <div>
              <div className="card" style={{ padding: '1.75rem', position: 'sticky', top: '100px' }}>
                <h3 style={{ fontSize: '1.2rem', fontWeight: 700, marginBottom: '1.25rem', borderBottom: '1px solid var(--card-border)', paddingBottom: '0.75rem' }}>
                  {tr('bookingSummary')}
                </h3>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', fontSize: '0.9rem', marginBottom: '1.25rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
                    <span>{tr('instructor')}</span>
                    <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{instructor?.user?.first_name} {instructor?.user?.last_name}</span>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
                    <span>{tr('format')}</span>
                    <span style={{ color: 'var(--text-primary)', fontWeight: 500, textTransform: 'capitalize' }}>
                      {sessionType.replace('-', ' ')}
                    </span>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
                    <span>{tr('baseHourlyRate')}</span>
                    <span>{baseRate} ETB</span>
                  </div>

                  {sessionType !== '1-on-1' && selectedSlot?.price == null && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--success)' }}>
                      <span>{tr('groupDiscount')}</span>
                      <span>-{baseRate - calculatedPrice} ETB</span>
                    </div>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--card-border)', paddingTop: '1rem', marginTop: '0.5rem', fontWeight: 700, fontSize: '1.2rem', color: 'var(--text-primary)' }}>
                    <span>{tr('totalAmount')}</span>
                    <span style={{ color: 'var(--highlight-text)' }}>{calculatedPrice} ETB</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleBooking}
                  disabled={submitting || !selectedSlotId}
                  className="btn-primary"
                  style={{
                    width: '100%',
                    padding: '0.85rem',
                    fontSize: '1rem',
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.5rem',
                    opacity: submitting || !selectedSlotId ? 0.7 : 1,
                  }}
                >
                  <CreditCard size={18} />
                  {submitting ? tr('processingBooking') : tr('proceedToPaymentChapa')}
                </button>

                <div style={{ marginTop: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <CheckCircle2 size={14} color="var(--success)" />{' '}{tr('escrowProtectedPaymentRelease')}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <CheckCircle2 size={14} color="var(--success)" />{' '}{tr('automatedGoogleMeetLink')}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <CheckCircle2 size={14} color="var(--success)" />{' '}{tr('fullRefundIfSession')}
                  </div>
                </div>
              </div>
            </div>

          </div>
        </div>
      </div>

      <Footer />
    </main>
  );
}
