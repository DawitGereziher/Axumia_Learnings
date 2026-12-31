'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ClipboardList, Clock, CheckCircle2, XCircle, RefreshCw,
  ExternalLink, AlertTriangle, Loader2, Video, CalendarDays,
  PlusCircle, ChevronRight, BookOpen, Link2, CreditCard,
} from 'lucide-react';
import SessionMonitoringIndicator from '@/components/settings/SessionMonitoringIndicator';
import { initiateUnifiedCheckout } from '@/lib/checkout';
import { responseError } from '@/lib/http';
import { useTranslations, useFormatter } from 'next-intl';
import DisputePanel from '@/components/help/DisputePanel';
import MessageButton from '@/components/messages/MessageButton';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

type RequestStatus = 'open' | 'in_progress' | 'completed' | 'cancelled';

interface MyRequest {
  id: string;
  title: string;
  description: string;
  subject_area: string;
  budget_max_per_hour: number;
  estimated_hours: number;
  deadline: string;
  status: RequestStatus;
  created_at: string;
  _count: { bids: number };
  session: {
    auto_confirm_at?: string | null;
    helper_id?: string;
    disputed_at?: string | null;
    id: string;
    status: 'awaiting_payment' | 'scheduled' | 'in_progress' | 'helper_completed' | 'completed' | 'disputed' | 'cancelled';
    meeting_link: string | null;
    actual_hours: number | null;
    started_at: string | null;
    completed_at: string | null;
    platform: string | null;
    platform_meeting_id: string | null;
    session_started_at: string | null;
    session_ended_at: string | null;
    session_duration_m: number | null;
    session_flag: string | null;
  } | null;
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; color: string; bg: string; icon: React.ReactNode }> = {
    open:        { label: 'Open',        color: 'var(--success)', bg: 'rgba(16,185,129,0.12)',  icon: <Clock size={11} /> },
    in_progress: { label: 'In Progress', color: 'var(--warning)', bg: 'rgba(245,158,11,0.12)', icon: <Loader2 size={11} /> },
    completed:   { label: 'Completed',   color: 'var(--info)', bg: 'rgba(99,102,241,0.12)',  icon: <CheckCircle2 size={11} /> },
    cancelled:   { label: 'Cancelled',   color: 'var(--error)', bg: 'rgba(239,68,68,0.12)',   icon: <XCircle size={11} /> },
  };
  const s = map[status] || map['open'];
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

function SessionBadge({ status }: { status: string }) {
  const t = useTranslations('pages.helpRequestsMine');
  const map: Record<string, { label: string; color: string }> = {
    awaiting_payment: { label: `💳 ${t('sessionStatus.awaiting_payment')}`, color: 'var(--warning)' },
    scheduled:        { label: `📅 ${t('sessionStatus.scheduled')}`,        color: 'var(--info)' },
    in_progress:      { label: `🔴 ${t('sessionStatus.in_progress')}`,      color: 'var(--warning)' },
    helper_completed: { label: `⏳ ${t('sessionStatus.helper_completed')}`, color: 'var(--warning)' },
    completed:        { label: `✓ ${t('sessionStatus.completed')}`,         color: 'var(--success)' },
    disputed:         { label: `⚠ ${t('sessionStatus.disputed')}`,          color: 'var(--error)' },
    cancelled:        { label: `✕ ${t('sessionStatus.cancelled')}`,         color: 'var(--error)' },
  };
  const s = map[status] || { label: status, color: 'var(--text-secondary)' };
  return (
    <span style={{
      color: s.color, background: `${s.color}14`, border: `1px solid ${s.color}35`,
      borderRadius: 999, padding: '0.25rem 0.65rem',
      fontSize: '0.72rem', fontWeight: 700,
    }}>
      {s.label}
    </span>
  );
}

function RequestCard({ req, onRefresh }: { req: MyRequest; onRefresh: () => void }) {
  const format = useFormatter();
  const t = useTranslations('pages.helpRequestsMine');
  const daysLeft = Math.ceil((new Date(req.deadline).getTime() - Date.now()) / 86400000);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [disputing, setDisputing] = useState(false);
  const [disputeReason, setDisputeReason] = useState('');

  const cancelRequest = async () => {
    if (!confirm(t('cancelRequestConfirm'))) return;
    setBusy(true);
    setActionError('');
    try {
      const res = await authFetch(`${API}/api/help-requests/${req.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(await responseError(res, t('cancelRequestFailed')));
      onRefresh();
    } catch (e) {
      setActionError((e instanceof Error && e.message) || t('cancelRequestFailed'));
    } finally {
      setBusy(false);
    }
  };

  const confirmSession = async (confirmed: boolean) => {
    if (!req.session) return;
    if (confirmed && !confirm(t('confirmSessionConfirm'))) return;
    if (!confirmed && !disputeReason.trim()) {
      setActionError(t('disputeReasonRequired'));
      return;
    }
    setBusy(true);
    setActionError('');
    try {
      const res = await authFetch(`${API}/api/help-requests/sessions/${req.session.id}/confirm`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(confirmed ? { confirmed } : { confirmed, reason: disputeReason.trim() }),
      });
      if (!res.ok) throw new Error(await responseError(res, t('confirmSessionFailed')));
      onRefresh();
    } catch (e) {
      setActionError((e instanceof Error && e.message) || t('confirmSessionFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <article style={{
      background: 'var(--card-bg)',
      border: `1px solid ${
        req.status === 'in_progress' ? 'rgba(245,158,11,0.3)' :
        req.status === 'completed'   ? 'rgba(99,102,241,0.25)' :
        req.status === 'cancelled'   ? 'rgba(239,68,68,0.15)' :
        'rgba(255,255,255,0.07)'
      }`,
      borderRadius: 20,
      padding: '1.75rem',
      transition: 'border-color 0.2s',
    }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <span style={{
            background: 'rgba(99,102,241,0.15)', color: 'var(--info)',
            border: '1px solid rgba(99,102,241,0.25)', borderRadius: 999,
            padding: '0.2rem 0.65rem', fontSize: '0.72rem', fontWeight: 700, textTransform: 'capitalize',
          }}>
            {req.subject_area}
          </span>
          <StatusBadge status={req.status} />
          {req.session && <SessionBadge status={req.session.status} />}
        </div>
        <Link
          href={`/help-requests/${req.id}`}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: 'var(--text-secondary)', fontSize: '0.8rem', textDecoration: 'none' }}
        >
          {t('viewDetails')}{' '}<ExternalLink size={12} />
        </Link>
      </div>

      <h2 style={{ fontFamily: 'Outfit,sans-serif', fontWeight: 700, fontSize: '1.1rem', color: 'var(--text-primary)', marginBottom: '0.5rem', lineHeight: 1.35 }}>
        {req.title}
      </h2>
      <p style={{ color: 'var(--text-muted)', fontSize: '0.855rem', lineHeight: 1.55, marginBottom: '1rem' }}>
        {req.description.length > 120 ? `${req.description.slice(0, 120)}…` : req.description}
      </p>

      {/* Meta */}
      <div style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap', fontSize: '0.8rem', color: 'var(--text-secondary)', paddingTop: '0.75rem', borderTop: '1px solid var(--card-border)', marginBottom: req.session ? '1.25rem' : 0 }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
          <CalendarDays size={13} />
          {daysLeft > 0 ? t('dRemaining', { daysLeft: daysLeft ?? '' }) : t('deadlinePassed')}
        </span>
        <span style={{ color: 'var(--text-muted)' }}>
          ≤ <strong style={{ color: 'var(--gold)' }}>{t('etbHr', { perHour: Number(req.budget_max_per_hour) })}</strong>
        </span>
        <span style={{ color: 'var(--text-muted)' }}>
          <strong style={{ color: 'var(--text-secondary)' }}>{req._count.bids}</strong>{' '}{t('bids')}
        </span>
      </div>

      {req.status === 'open' && (
        <div style={{ marginTop: '1rem' }}>
          <button
            type="button"
            onClick={cancelRequest}
            disabled={busy}
            style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.3)', color: 'var(--error)', borderRadius: 10, padding: '0.45rem 1rem', fontSize: '0.82rem', fontWeight: 700, cursor: busy ? 'not-allowed' : 'pointer' }}
          >
            {busy ? t('working') : t('cancelRequest')}
          </button>
        </div>
      )}

      {actionError && (
        <div role="alert" style={{ marginTop: '0.75rem', marginBottom: '0.75rem', color: 'var(--error)', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <AlertTriangle size={14} /> {actionError}
        </div>
      )}

      {/* Session panel — visible after bid accepted */}
      {req.session && (
        <div style={{
          background: req.session.status === 'completed'
            ? 'rgba(99,102,241,0.05)'
            : req.session.status === 'in_progress'
            ? 'rgba(245,158,11,0.05)'
            : 'rgba(16,185,129,0.05)',
          border: `1px solid ${
            req.session.status === 'completed'   ? 'rgba(99,102,241,0.2)' :
            req.session.status === 'in_progress' ? 'rgba(245,158,11,0.2)' :
            'rgba(16,185,129,0.15)'
          }`,
          borderRadius: 14, padding: '1.25rem',
        }}>
          <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <Video size={14} />{' '}{t('session')}
          </div>

          {req.session.status === 'awaiting_payment' ? (
            <div style={{
              background: 'rgba(245,158,11,0.08)',
              border: '1px solid rgba(245,158,11,0.25)',
              borderRadius: 12,
              padding: '1rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.75rem',
            }}>
              <p style={{ fontSize: '0.86rem', color: 'var(--warning)', margin: 0, lineHeight: 1.5 }}>
                ⚠️ <strong>{t('escrowDepositPending')}</strong>{' '}{t('youAcceptedAnOffer')}
              </p>
              <div>
                <button
                  onClick={async () => {
                    try {
                      await initiateUnifiedCheckout({
                        entityType: 'help_session',
                        entityId: req.session!.id,
                      });
                    } catch (err: any) {
                      alert(err.message || t('paymentInitiationFailed'));
                    }
                  }}
                  className="btn-primary"
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
                    padding: '0.5rem 1.1rem', fontSize: '0.85rem', fontWeight: 700,
                  }}
                >
                  <CreditCard size={15} />{' '}{t('payEscrowViaChapa')}
                </button>
              </div>
            </div>
          ) : req.session.meeting_link ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>{t('meetingLink')}</span>
              <a
                href={req.session.meeting_link}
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
                <Link2 size={12} />{' '}{t('joinSession')}
              </a>
            </div>
          ) : req.session.status === 'scheduled' ? (
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>
              {t('waitingForInstructorTo')}
            </p>
          ) : null}

          {req.session.status === 'helper_completed' && (
            <div style={{ marginTop: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              <p style={{ fontSize: '0.85rem', color: 'var(--warning)', margin: 0, lineHeight: 1.5 }}>
                {t('helperMarkedComplete', { hours: Number(req.session.actual_hours ?? 0) })}
              </p>
              {req.session.auto_confirm_at && (
                <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>
                  {t('autoConfirmAt', { at: format.dateTime(new Date(req.session.auto_confirm_at), { dateStyle: 'medium', timeStyle: 'short' }) })}
                </p>
              )}
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button type="button" className="btn-primary" disabled={busy} onClick={() => confirmSession(true)} style={{ padding: '0.45rem 1rem', fontSize: '0.82rem', fontWeight: 700 }}>
                  {t('confirmSession')}
                </button>
                <button type="button" disabled={busy} aria-expanded={disputing} onClick={() => setDisputing((v) => !v)} style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.3)', color: 'var(--error)', borderRadius: 10, padding: '0.45rem 1rem', fontSize: '0.82rem', fontWeight: 700, cursor: busy ? 'not-allowed' : 'pointer' }}>
                  {t('disputeSession')}
                </button>
              </div>
              {disputing && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                  <label htmlFor={`dispute-${req.session.id}`} style={{ fontSize: '0.8rem', fontWeight: 600 }}>
                    {t('disputeReasonLabel')}
                  </label>
                  <textarea
                    id={`dispute-${req.session.id}`}
                    value={disputeReason}
                    onChange={(e) => setDisputeReason(e.target.value)}
                    maxLength={2000}
                    rows={3}
                    placeholder={t('disputeReasonPlaceholder')}
                    style={{ width: '100%', borderRadius: 8, border: '1px solid var(--border)', padding: '0.5rem', background: 'transparent', color: 'inherit', font: 'inherit' }}
                  />
                  <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('disputeReasonHint')}</p>
                  <button type="button" disabled={busy || !disputeReason.trim()} onClick={() => confirmSession(false)} style={{ alignSelf: 'flex-start', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.3)', color: 'var(--error)', borderRadius: 10, padding: '0.45rem 1rem', fontSize: '0.82rem', fontWeight: 700, cursor: busy ? 'not-allowed' : 'pointer' }}>
                    {t('sendDispute')}
                  </button>
                </div>
              )}
            </div>
          )}

          {req.session.status === 'disputed' && (
            <p style={{ marginTop: '0.75rem', fontSize: '0.85rem', color: 'var(--error)', marginBottom: 0 }}>
              {t('disputeUnderReview')}
            </p>
          )}
          {(req.session.status === 'disputed' || req.session.disputed_at) && <DisputePanel sessionId={req.session.id} />}
          {req.session.helper_id && req.session.status !== 'cancelled' && (
            <div style={{ marginTop: '0.75rem' }}>
              <MessageButton contextType="help_request" contextId={req.id} recipientId={req.session.helper_id} label={t('messageHelper')} compact />
            </div>
          )}

          {req.session.status === 'completed' && (
            <div style={{ marginTop: '0.75rem', display: 'flex', gap: '1.5rem', flexWrap: 'wrap', fontSize: '0.82rem' }}>
              <span style={{ color: 'var(--text-muted)' }}>
                {t('actualHours')}{' '}<strong style={{ color: 'var(--info)' }}>{req.session.actual_hours}h</strong>
              </span>
              {req.session.completed_at && (
                <span style={{ color: 'var(--text-muted)' }}>
                  {t('completed')}{' '}<strong style={{ color: 'var(--text-secondary)' }}>{format.dateTime(new Date(req.session.completed_at), { dateStyle: 'medium' })}</strong>
                </span>
              )}
            </div>
          )}

          {/* Session Monitoring Indicator */}
          <SessionMonitoringIndicator
            platform={req.session.platform}
            sessionStartedAt={req.session.session_started_at}
            sessionEndedAt={req.session.session_ended_at}
            sessionDurationM={req.session.session_duration_m}
            sessionFlag={req.session.session_flag}
          />
        </div>
      )}
    </article>
  );
}

type Filter = 'all' | RequestStatus;

export default function MyRequestsPage() {
  const t = useTranslations('pages.helpRequestsMine');
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const [reqs, setReqs] = useState<MyRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  useEffect(() => {
    if (!authLoading && !user) router.push('/login');
  }, [user, authLoading, router]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch(`${API}/api/help-requests/mine`);
      if (!res.ok) throw new Error((await res.json()).message || t('failedToLoadRequests'));
      setReqs(await res.json());
    } catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    if (user) load();
  }, [user, load]);

  const filtered = filter === 'all' ? reqs : reqs.filter(r => r.status === filter);

  const counts = {
    all: reqs.length,
    open: reqs.filter(r => r.status === 'open').length,
    in_progress: reqs.filter(r => r.status === 'in_progress').length,
    completed: reqs.filter(r => r.status === 'completed').length,
    cancelled: reqs.filter(r => r.status === 'cancelled').length,
  };

  const FILTERS: { id: Filter; label: string; color: string }[] = [
    { id: 'all',         label: `All (${counts.all})`,                  color: 'var(--text-secondary)' },
    { id: 'open',        label: `Open (${counts.open})`,                color: 'var(--success)' },
    { id: 'in_progress', label: `In Progress (${counts.in_progress})`,  color: 'var(--warning)' },
    { id: 'completed',   label: `Completed (${counts.completed})`,      color: 'var(--info)' },
  ];

  if (authLoading || !user) return (
    <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: 40, height: 40, borderRadius: '50%', border: '3px solid #10b981', borderTopColor: 'transparent', animation: 'spin 0.8s linear infinite' }} />
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </main>
  );

  return (
    <main style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', background: 'var(--bg-primary, #0a0d14)' }}>
      <Navbar />
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>

      <div style={{ paddingTop: '80px', flex: 1 }}>

        {/* Header */}
        <div style={{ background: 'linear-gradient(180deg, rgba(99,102,241,0.07) 0%, transparent 60%)', padding: '2.5rem 2rem 0' }}>
          <div className="container" style={{ maxWidth: 1720 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.5rem' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem' }}>
                  <Link href="/help-requests" style={{ color: 'var(--text-muted)', textDecoration: 'none', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                    <BookOpen size={14} />{' '}{t('helpRequests')}
                  </Link>
                  <ChevronRight className="flip-rtl" size={14} color="var(--text-secondary)" />
                  <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>{t('myRequests')}</span>
                </div>
                <h1 style={{ fontFamily: 'Outfit,sans-serif', fontWeight: 800, fontSize: '2.25rem', marginBottom: '0.35rem', letterSpacing: '-0.02em' }}>
                  {t('my')}{' '}<span className="gradient-text">{t('requestsSessions')}</span>
                </h1>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.95rem' }}>
                  {t('trackAllYourPosted')}
                </p>
              </div>

              <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                <button
                  id="my-requests-refresh"
                  onClick={load}
                  disabled={loading}
                  style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', background: 'var(--overlay-1)', border: '1px solid var(--card-border)', borderRadius: 10, padding: '0.6rem 1rem', color: 'var(--text-secondary)', cursor: loading ? 'not-allowed' : 'pointer', fontSize: '0.85rem', fontWeight: 600 }}
                >
                  <RefreshCw size={14} style={{ animation: loading ? 'spin 0.8s linear infinite' : 'none' }} />
                  {t('refresh')}
                </button>
                <Link
                  href="/help-requests/new"
                  className="btn-primary"
                  style={{ padding: '0.65rem 1.4rem', fontSize: '0.88rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
                >
                  <PlusCircle size={15} />{' '}{t('newRequest')}
                </Link>
              </div>
            </div>

            {/* Stats */}
            {!loading && reqs.length > 0 && (
              <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap', padding: '1rem 0', borderTop: '1px solid var(--card-border)' }}>
                {[
                  { label: 'Total Requests',       value: counts.all,         color: 'var(--text-secondary)' },
                  { label: 'Open For Bidding',     value: counts.open,        color: 'var(--success)' },
                  { label: 'In Progress Sessions', value: counts.in_progress, color: 'var(--warning)' },
                  { label: 'Completed',            value: counts.completed,   color: 'var(--info)' },
                ].map(s => (
                  <div key={s.label} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem' }}>
                    <span style={{ fontWeight: 800, color: s.color, fontSize: '1.1rem' }}>{s.value}</span>
                    <span style={{ color: 'var(--text-muted)' }}>{s.label}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Content */}
        <div className="container" style={{ maxWidth: 1720, padding: '2rem 2rem 4rem' }}>

          {/* Filter tabs */}
          {!loading && reqs.length > 0 && (
            <div style={{ display: 'flex', gap: '0.35rem', marginBottom: '1.5rem', flexWrap: 'wrap' }}>
              {FILTERS.map(f => (
                <button
                  key={f.id}
                  id={`req-filter-${f.id}`}
                  onClick={() => setFilter(f.id)}
                  style={{
                    padding: '0.5rem 1rem', borderRadius: 999, border: 'none',
                    cursor: 'pointer', fontSize: '0.82rem', fontWeight: 700,
                    background: filter === f.id ? `${f.color}20` : 'rgba(255,255,255,0.04)',
                    color: filter === f.id ? f.color : 'var(--text-secondary)',
                    outline: filter === f.id ? `1px solid ${f.color}40` : '1px solid rgba(255,255,255,0.06)',
                    transition: 'all 0.15s',
                  }}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}

          {error && (
            <div style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: 12, padding: '0.875rem 1.25rem', color: 'var(--error)', marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem' }}>
              <AlertTriangle size={16} /> {error}
            </div>
          )}

          {loading && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 20, padding: '1.75rem', height: 180 }} />
              ))}
            </div>
          )}

          {!loading && reqs.length === 0 && (
            <div style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 24, padding: '4rem 2rem', textAlign: 'center' }}>
              <div style={{ width: 64, height: 64, borderRadius: '50%', background: 'rgba(99,102,241,0.1)', border: '1px solid rgba(99,102,241,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.25rem' }}>
                <ClipboardList size={28} color="var(--info)" />
              </div>
              <h2 style={{ fontWeight: 700, fontSize: '1.25rem', marginBottom: '0.5rem' }}>{t('noRequestsYet')}</h2>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', maxWidth: 380, margin: '0 auto 2rem' }}>
                {t('postAHelpRequest')}
              </p>
              <Link href="/help-requests/new" className="btn-primary" style={{ padding: '0.75rem 2rem' }}>
                {t('postYourFirstRequest')}
              </Link>
            </div>
          )}

          {!loading && filtered.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(500px, 1fr))', gap: '1.25rem' }}>
              {filtered.map(req => (
                <RequestCard key={req.id} req={req} onRefresh={load} />
              ))}
            </div>
          )}

          {!loading && reqs.length > 0 && filtered.length === 0 && (
            <div style={{ background: 'var(--overlay-1)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '3rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
              {t('noRequestsFound', { filter: filter ?? '' })}
            </div>
          )}

        </div>
      </div>
      <Footer />
    </main>
  );
}
