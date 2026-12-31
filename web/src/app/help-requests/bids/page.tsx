'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Briefcase, Clock, CheckCircle2, XCircle, ChevronRight,
  ExternalLink, RefreshCw, Link2, AlertTriangle, Loader2,
  CalendarDays, DollarSign, Video, Star, BookOpen,
} from 'lucide-react';
import MeetingCreator from '@/components/MeetingCreator';
import { useTranslations, useFormatter } from 'next-intl';
import DisputePanel from '@/components/help/DisputePanel';
import MessageButton from '@/components/messages/MessageButton';
import { responseError } from '@/lib/http';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

// ── Types ─────────────────────────────────────────────────────────────────────
interface HelpBid {
  id: string;
  quoted_rate: number;
  estimated_hours: number;
  message: string;
  status: 'pending' | 'accepted' | 'rejected';
  created_at: string;
  request: {
    id: string;
    title: string;
    subject_area: string;
    description: string;
    deadline: string;
    status: string;
    budget_max_per_hour: number;
  };
  session: {
    auto_confirm_at?: string | null;
    disputed_at?: string | null;
    id: string;
    status: 'awaiting_payment' | 'scheduled' | 'in_progress' | 'helper_completed' | 'completed' | 'disputed' | 'cancelled';
    meeting_link: string | null;
    actual_hours: number | null;
    started_at: string | null;
    completed_at: string | null;
  } | null;
}

// ── Status helpers ────────────────────────────────────────────────────────────
function BidStatusBadge({ status }: { status: string }) {
  const map: Record<string, { icon: React.ReactNode; label: string; color: string; bg: string }> = {
    pending:  { icon: <Clock size={12} />,        label: 'Pending',  color: 'var(--warning)', bg: 'rgba(245,158,11,0.12)'  },
    accepted: { icon: <CheckCircle2 size={12} />, label: 'Accepted', color: 'var(--success)', bg: 'rgba(16,185,129,0.12)'  },
    rejected: { icon: <XCircle size={12} />,      label: 'Rejected', color: 'var(--error)', bg: 'rgba(239,68,68,0.12)'  },
  };
  const s = map[status] || map['pending'];
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
      background: s.bg, color: s.color,
      border: `1px solid ${s.color}40`,
      borderRadius: 999, padding: '0.25rem 0.7rem',
      fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em',
    }}>
      {s.icon} {s.label}
    </span>
  );
}

function SessionStatusBadge({ status }: { status: string }) {
  const t = useTranslations('pages.helpRequestsMine');
  const tb = useTranslations('pages.helpRequestsBids');
  const map: Record<string, { label: string; color: string }> = {
    awaiting_payment: { label: t('sessionStatus.awaiting_payment'), color: 'var(--warning)' },
    scheduled:        { label: t('sessionStatus.scheduled'),        color: 'var(--info)' },
    in_progress:      { label: t('sessionStatus.in_progress'),      color: 'var(--warning)' },
    helper_completed: { label: tb('awaitingStudent'),               color: 'var(--warning)' },
    completed:        { label: t('sessionStatus.completed'),        color: 'var(--success)' },
    disputed:         { label: t('sessionStatus.disputed'),         color: 'var(--error)' },
    cancelled:        { label: t('sessionStatus.cancelled'),        color: 'var(--error)' },
  };
  const s = map[status] || { label: status, color: 'var(--text-secondary)' };
  return (
    <span style={{
      color: s.color, background: `${s.color}14`,
      border: `1px solid ${s.color}35`,
      borderRadius: 999, padding: '0.25rem 0.7rem',
      fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em',
    }}>
      {s.label}
    </span>
  );
}

// ── Set Meeting Link Form ─────────────────────────────────────────────────────
function SetLinkPanel({
  sessionId,
  onSuccess,
  requestTitle,
  estimatedHours,
}: {
  sessionId: string;
  onSuccess: () => void;
  requestTitle?: string;
  estimatedHours?: number;
}) {
  const t = useTranslations('pages.helpRequestsBids');
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [showMeetingCreator, setShowMeetingCreator] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const res = await authFetch(`${API}/api/help-requests/sessions/${sessionId}/link`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingLink: link }),
      });
      if (!res.ok) throw new Error(await responseError(res, t('failedToSetMeeting')));
      onSuccess();
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };

  const handleMeetingCreated = async (meetingUrl: string, platform: 'zoom' | 'google') => {
    try {
      const res = await authFetch(`${API}/api/help-requests/sessions/${sessionId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meeting_link: meetingUrl }),
      });

      
      if (res.ok) {
        onSuccess();
        setShowMeetingCreator(false);
      } else {
        throw new Error(await responseError(res, t('failedToLinkMeeting')));
      }
    } catch (err: any) {
      setErr(err.message);
    }
  };

  return (
    <div style={{ marginTop: '1rem' }}>
      {!showMeetingCreator ? (
        <>
          <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
            <button
              onClick={() => setShowMeetingCreator(true)}
              className="btn-ghost"
              style={{
                flex: 1,
                padding: '0.6rem 1rem',
                fontSize: '0.85rem',
                background: 'rgba(16,185,129,0.1)',
                border: '1px solid rgba(16,185,129,0.3)',
                color: 'var(--success)',
              }}
            >
              {t('autoCreateMeeting')}
            </button>
            <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem', alignSelf: 'center' }}>{t('or')}</span>
          </div>
          
          <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            <label htmlFor={`link-input-${sessionId}`} style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
              {t('pasteManualLink')}
            </label>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <input aria-label={t('httpsZoomUsJ')}
                id={`link-input-${sessionId}`}
                type="url"
                className="input-field"
                placeholder={t('httpsZoomUsJ')}
                value={link}
                onChange={e => setLink(e.target.value)}
                required
                style={{ flex: 1, padding: '0.65rem 1rem', fontSize: '0.875rem' }}
              />
              <button
                id={`link-submit-${sessionId}`}
                type="submit"
                disabled={busy}
                style={{
                  display: 'flex', alignItems: 'center', gap: '0.35rem',
                  padding: '0.65rem 1.1rem', borderRadius: 10,
                  background: busy ? 'rgba(16,185,129,0.5)' : 'rgba(16,185,129,0.8)',
                  border: 'none', color: '#fff', cursor: busy ? 'not-allowed' : 'pointer',
                  fontWeight: 700, fontSize: '0.85rem', whiteSpace: 'nowrap',
                  transition: 'background 0.15s',
                }}
              >
                {busy ? <Loader2 size={14} style={{ animation: 'spin 0.8s linear infinite' }} /> : <Link2 size={14} />}
                {busy ? t('saving') : t('setLink')}
              </button>
            </div>
            {err && (
              <span style={{ fontSize: '0.78rem', color: 'var(--error)', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                <AlertTriangle size={12} /> {err}
              </span>
            )}
          </form>
        </>
      ) : (
        <MeetingCreator
          onMeetingCreated={handleMeetingCreated}
          defaultTitle={requestTitle || 'Help Session'}
          defaultDuration={estimatedHours ? estimatedHours * 60 : 60}
          scheduledTime={new Date()}
        />
      )}
    </div>
  );
}

// ── Complete Session Form ─────────────────────────────────────────────────────
function CompletePanel({
  sessionId,
  estimatedHours,
  onSuccess,
}: {
  sessionId: string;
  estimatedHours: number;
  onSuccess: () => void;
}) {
  const t = useTranslations('pages.helpRequestsBids');
  const [hours, setHours] = useState(String(estimatedHours));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const res = await authFetch(`${API}/api/help-requests/sessions/${sessionId}/complete`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actualHours: parseFloat(hours) }),
      });
      if (!res.ok) throw new Error(await responseError(res, t('failedToCompleteSession')));
      onSuccess();
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} style={{ marginTop: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
      <label htmlFor={`hours-input-${sessionId}`} style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
        {t('actualHoursSpent')}
      </label>
      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
        <input
          id={`hours-input-${sessionId}`}
          type="number"
          className="input-field"
          placeholder="e.g. 2.5"
          value={hours}
          onChange={e => setHours(e.target.value)}
          min="0.1"
          step="0.5"
          required
          style={{ flex: 1, padding: '0.65rem 1rem', fontSize: '0.875rem' }}
        />
        <button
          id={`complete-submit-${sessionId}`}
          type="submit"
          disabled={busy}
          style={{
            display: 'flex', alignItems: 'center', gap: '0.35rem',
            padding: '0.65rem 1.1rem', borderRadius: 10,
            background: busy ? 'rgba(245,158,11,0.5)' : 'rgba(245,158,11,0.8)',
            border: 'none', color: '#fff', cursor: busy ? 'not-allowed' : 'pointer',
            fontWeight: 700, fontSize: '0.85rem', whiteSpace: 'nowrap',
            transition: 'background 0.15s',
          }}
        >
          {busy ? <Loader2 size={14} style={{ animation: 'spin 0.8s linear infinite' }} /> : <Star size={14} />}
          {busy ? t('saving') : t('complete')}
        </button>
      </div>
      {err && (
        <span style={{ fontSize: '0.78rem', color: 'var(--error)', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
          <AlertTriangle size={12} /> {err}
        </span>
      )}
    </form>
  );
}

// ── Main Component ─────────────────────────────────────────────────────────────
export default function MyBidsPage() {
  const format = useFormatter();
  const t = useTranslations('pages.helpRequestsBids');
  const { user } = useAuth();
  const router = useRouter();
  const [bids, setBids] = useState<HelpBid[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchBids = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch(`${API}/api/help-requests/bids/mine`);
      if (!res.ok) throw new Error(t('failedToFetchBids'));
      const data = await res.json();
      setBids(data);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) fetchBids();
  }, [user, fetchBids]);

  const handleRefresh = () => fetchBids();

  const [withdrawingId, setWithdrawingId] = useState<string | null>(null);
  const withdrawBid = async (bidId: string) => {
    if (!confirm(t('withdrawBidConfirm'))) return;
    setWithdrawingId(bidId);
    setError('');
    try {
      const res = await authFetch(`${API}/api/help-requests/bids/${bidId}/withdraw`, { method: 'DELETE' });
      if (!res.ok) throw new Error(await responseError(res, t('withdrawBidFailed')));
      setBids(prev => prev.filter(b => b.id !== bidId));
    } catch (e) {
      setError((e instanceof Error && e.message) || t('withdrawBidFailed'));
    } finally {
      setWithdrawingId(null);
    }
  };

  if (loading) {
    return (
      <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ width: 40, height: 40, borderRadius: '50%', border: '3px solid #10b981', borderTopColor: 'transparent', animation: 'spin 0.8s linear infinite' }} />
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </main>
    );
  }

  return (
    <main style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
      <Navbar />
      <div style={{ paddingTop: '84px', flex: 1 }}>
        <div className="container" style={{ maxWidth: 1000, padding: '2.5rem 1.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem' }}>
            <div>
              <h1 style={{ fontFamily: 'Outfit,sans-serif', fontWeight: 800, fontSize: '1.75rem', marginBottom: '0.5rem' }}>
                {t('myBids')}
              </h1>
              <p style={{ color: 'var(--text-muted)', fontSize: '0.95rem' }}>
                {t('trackYourSubmittedBids')}
              </p>
            </div>
            <button
              onClick={handleRefresh}
              style={{
                display: 'flex', alignItems: 'center', gap: '0.5rem',
                padding: '0.65rem 1.2rem', borderRadius: 10,
                background: 'rgba(99,102,241,0.1)', border: '1px solid rgba(99,102,241,0.3)',
                color: 'var(--info)', cursor: 'pointer', fontWeight: 600, fontSize: '0.9rem',
                transition: 'background 0.15s',
              }}
            >
              <RefreshCw size={16} />{' '}{t('refresh')}
            </button>
          </div>

          {error && (
            <div role="alert" style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: 12, padding: '1rem', marginBottom: '1.5rem', color: 'var(--error)', fontSize: '0.9rem' }}>
              {error}
            </div>
          )}

          {bids.length === 0 ? (
            <div className="glass" style={{ borderRadius: 20, padding: '3rem', textAlign: 'center' }}>
              <Briefcase size={48} style={{ color: 'var(--text-muted)', marginBottom: '1rem' }} />
              <h3 style={{ fontWeight: 700, fontSize: '1.1rem', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
                {t('noBidsYet')}
              </h3>
              <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginBottom: '1.5rem' }}>
                {t('startBrowsingHelpRequests')}
              </p>
              <Link
                href="/help-requests"
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: '0.5rem',
                  padding: '0.75rem 1.5rem', borderRadius: 10,
                  background: 'rgba(99,102,241,0.15)', border: '1px solid rgba(99,102,241,0.3)',
                  color: 'var(--info)', textDecoration: 'none', fontWeight: 600, fontSize: '0.9rem',
                }}
              >
                {t('browseRequests')}{' '}<ChevronRight className="flip-rtl" size={16} />
              </Link>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {bids.map((bid) => {
                const totalEst = Math.round(bid.quoted_rate * bid.estimated_hours);
                return (
                  <div key={bid.id} className="card" style={{ padding: '1.5rem' }}>
                    {/* Header */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1rem' }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem', flexWrap: 'wrap' }}>
                          <BidStatusBadge status={bid.status} />
                          {bid.session && <SessionStatusBadge status={bid.session.status} />}
                        </div>
                        <Link
                          href={`/help-requests/${bid.request.id}`}
                          style={{
                            fontWeight: 700, fontSize: '1.05rem', color: 'var(--text-primary)',
                            textDecoration: 'none', display: 'block', marginBottom: '0.4rem',
                          }}
                        >
                          {bid.request.title}
                        </Link>
                        <div style={{ display: 'flex', gap: '1rem', fontSize: '0.8rem', color: 'var(--text-muted)', flexWrap: 'wrap' }}>
                          <span style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                            <BookOpen size={12} /> {bid.request.subject_area}
                          </span>
                          <span style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                            <CalendarDays size={12} /> {format.dateTime(new Date(bid.request.deadline), { dateStyle: 'medium' })}
                          </span>
                        </div>
                      </div>
                      <div style={{ textAlign: 'end', flexShrink: 0 }}>
                        <div style={{ fontWeight: 800, color: 'var(--gold)', fontSize: '1.15rem' }}>
                          {t('etbHr', { quotedRate: Number(bid.quoted_rate) })}
                        </div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                          ~{bid.estimated_hours}h · <strong style={{ color: 'var(--text-secondary)' }}>{t('etb', { totalEst: Number(totalEst) })}</strong>
                        </div>
                      </div>
                    </div>

                    {/* Bid message */}
                    <div style={{ 
                      background: 'rgba(148,163,184,0.05)', 
                      border: '1px solid rgba(148,163,184,0.1)', 
                      borderRadius: 10, 
                      padding: '0.75rem 1rem', 
                      marginBottom: '1rem',
                      fontSize: '0.85rem', 
                      color: 'var(--text-secondary)',
                      lineHeight: 1.6,
                    }}>
                      {bid.message}
                    </div>

                    {bid.status !== 'rejected' && (
                      <div style={{ marginBottom: '0.75rem' }}>
                        <MessageButton contextType="help_request" contextId={bid.request.id} label={t('messageStudent')} compact />
                      </div>
                    )}

                    {bid.status === 'pending' && (
                      <div style={{ marginBottom: '0.5rem' }}>
                        <button
                          type="button"
                          onClick={() => withdrawBid(bid.id)}
                          disabled={withdrawingId === bid.id}
                          style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.3)', color: 'var(--error)', borderRadius: 10, padding: '0.45rem 1rem', fontSize: '0.82rem', fontWeight: 700, cursor: withdrawingId === bid.id ? 'not-allowed' : 'pointer' }}
                        >
                          {withdrawingId === bid.id ? t('withdrawing') : t('withdrawBid')}
                        </button>
                      </div>
                    )}

                    {/* ── Accepted bid: session management ── */}
                    {bid.status === 'accepted' && bid.session && (
                      <div style={{
                        background: 'rgba(16,185,129,0.05)',
                        border: '1px solid rgba(16,185,129,0.15)',
                        borderRadius: 14,
                        padding: '1.25rem',
                      }}>
                        <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--success)', marginBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                          <Video size={14} />{' '}{t('sessionDetails')}
                        </div>

                        {/* Meeting link */}
                        {bid.session.meeting_link ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>{t('meetingLink')}</span>
                            <a
                              href={bid.session.meeting_link}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{
                                display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
                                color: 'var(--success)', fontSize: '0.88rem', fontWeight: 600,
                                textDecoration: 'none', background: 'rgba(16,185,129,0.1)',
                                border: '1px solid rgba(16,185,129,0.25)', borderRadius: 8,
                                padding: '0.3rem 0.75rem',
                              }}
                            >
                              <ExternalLink size={12} />{' '}{t('openMeeting')}
                            </a>
                          </div>
                        ) : ['scheduled', 'in_progress'].includes(bid.session.status) ? (
                          <SetLinkPanel 
                            sessionId={bid.session.id} 
                            onSuccess={handleRefresh}
                            requestTitle={bid.request.title}
                            estimatedHours={bid.estimated_hours}
                          />
                        ) : null}

                        {/* Complete session */}
                        {bid.session.status === 'in_progress' && (
                          <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid var(--card-border)' }}>
                            <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--warning)', marginBottom: '0.25rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                              <Star size={13} />{' '}{t('sessionIsInProgress')}
                            </div>
                            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                              {t('whenYouVeFinished')}
                            </p>
                            <CompletePanel
                              sessionId={bid.session.id}
                              estimatedHours={bid.estimated_hours}
                              onSuccess={handleRefresh}
                            />
                          </div>
                        )}

                        {bid.session.status === 'helper_completed' && (
                          <p style={{ marginTop: '1rem', fontSize: '0.82rem', color: 'var(--warning)', marginBottom: 0 }}>
                            {t('awaitingStudentConfirmation')}
                            {bid.session.auto_confirm_at && (
                              <>
                                {' '}
                                {t('autoConfirmAt', { at: format.dateTime(new Date(bid.session.auto_confirm_at), { dateStyle: 'medium', timeStyle: 'short' }) })}
                              </>
                            )}
                          </p>
                        )}

                        {bid.session.status === 'disputed' && (
                          <p style={{ marginTop: '1rem', fontSize: '0.82rem', color: 'var(--error)', marginBottom: 0 }}>
                            {t('sessionDisputed')}
                          </p>
                        )}
                        {(bid.session.status === 'disputed' || bid.session.disputed_at) && (
                          <DisputePanel sessionId={bid.session.id} />
                        )}

                        {/* Completed session info */}
                        {bid.session.status === 'completed' && (
                          <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid var(--card-border)' }}>
                            <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--success)', marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                              <CheckCircle2 size={13} />{' '}{t('sessionCompleted')}
                            </div>
                            
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.75rem' }}>
                              <div>
                                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block' }}>{t('estimatedHours')}</span>
                                <span style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-secondary)' }}>{bid.estimated_hours}h</span>
                              </div>
                              <div>
                                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block' }}>{t('actualHours')}</span>
                                <span style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--success)' }}>{bid.session.actual_hours}h</span>
                              </div>
                            </div>

                            {bid.session.started_at && (
                              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                                <span style={{ fontWeight: 600 }}>{t('started')}</span> {format.dateTime(new Date(bid.session.started_at), { dateStyle: 'medium', timeStyle: 'short' })}
                              </div>
                            )}
                            
                            {bid.session.completed_at && (
                              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                                <span style={{ fontWeight: 600 }}>{t('completed')}</span> {format.dateTime(new Date(bid.session.completed_at), { dateStyle: 'medium', timeStyle: 'short' })}
                              </div>
                            )}

                            {bid.session.actual_hours && bid.estimated_hours && (
                              <div style={{ 
                                marginTop: '0.5rem',
                                padding: '0.5rem 0.75rem',
                                background: bid.session.actual_hours > bid.estimated_hours 
                                  ? 'rgba(245,158,11,0.1)' 
                                  : 'rgba(16,185,129,0.1)',
                                border: bid.session.actual_hours > bid.estimated_hours 
                                  ? '1px solid rgba(245,158,11,0.3)' 
                                  : '1px solid rgba(16,185,129,0.3)',
                                borderRadius: 8,
                                fontSize: '0.8rem',
                                color: bid.session.actual_hours > bid.estimated_hours 
                                  ? '#f59e0b' 
                                  : '#10b981',
                              }}>
                                {bid.session.actual_hours > bid.estimated_hours 
                                  ? t('sessionTookExtraMinutes', { estimatedHours: Math.round((bid.session.actual_hours - bid.estimated_hours) * 60) })
                                  : t('sessionCompletedWithinEstimated')
                                }
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* ── Rejected info ── */}
                    {bid.status === 'rejected' && (
                      <div style={{
                        background: 'rgba(239,68,68,0.05)',
                        border: '1px solid rgba(239,68,68,0.15)',
                        borderRadius: 10,
                        padding: '0.75rem 1rem',
                        fontSize: '0.82rem',
                        color: 'var(--error)',
                        display: 'flex', alignItems: 'center', gap: '0.4rem',
                      }}>
                        <XCircle size={14} />{' '}{t('thisBidWasNot')}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
      <Footer />
    </main>
  );
}