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
    open:        { label: 'Open',        color: '#10b981', bg: 'rgba(16,185,129,0.12)',  icon: <Clock size={11} /> },
    in_progress: { label: 'In Progress', color: '#f59e0b', bg: 'rgba(245,158,11,0.12)', icon: <Loader2 size={11} /> },
    completed:   { label: 'Completed',   color: '#818cf8', bg: 'rgba(99,102,241,0.12)',  icon: <CheckCircle2 size={11} /> },
    cancelled:   { label: 'Cancelled',   color: '#ef4444', bg: 'rgba(239,68,68,0.12)',   icon: <XCircle size={11} /> },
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
    awaiting_payment: { label: `💳 ${t('sessionStatus.awaiting_payment')}`, color: '#f59e0b' },
    scheduled:        { label: `📅 ${t('sessionStatus.scheduled')}`,        color: '#818cf8' },
    in_progress:      { label: `🔴 ${t('sessionStatus.in_progress')}`,      color: '#f59e0b' },
    helper_completed: { label: `⏳ ${t('sessionStatus.helper_completed')}`, color: '#f59e0b' },
    completed:        { label: `✓ ${t('sessionStatus.completed')}`,         color: '#10b981' },
    disputed:         { label: `⚠ ${t('sessionStatus.disputed')}`,          color: '#ef4444' },
    cancelled:        { label: `✕ ${t('sessionStatus.cancelled')}`,         color: '#ef4444' },
  };
  const s = map[status] || { label: status, color: '#94a3b8' };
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
    if (!confirm(confirmed ? t('confirmSessionConfirm') : t('disputeSessionConfirm'))) return;
    setBusy(true);
    setActionError('');
    try {
      const res = await authFetch(`${API}/api/help-requests/sessions/${req.session.id}/confirm`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmed }),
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
      background: 'rgba(15,23,42,0.75)',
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
            background: 'rgba(99,102,241,0.15)', color: '#818cf8',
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
          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: '#475569', fontSize: '0.8rem', textDecoration: 'none' }}
        >
          {t('viewDetails')}{' '}<ExternalLink size={12} />
        </Link>
      </div>

      <h2 style={{ fontFamily: 'Outfit,sans-serif', fontWeight: 700, fontSize: '1.1rem', color: '#f1f5f9', marginBottom: '0.5rem', lineHeight: 1.35 }}>
        {req.title}
      </h2>
      <p style={{ color: '#64748b', fontSize: '0.855rem', lineHeight: 1.55, marginBottom: '1rem' }}>
        {req.description.length > 120 ? `${req.description.slice(0, 120)}…` : req.description}
      </p>

      {/* Meta */}
      <div style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap', fontSize: '0.8rem', color: '#475569', paddingTop: '0.75rem', borderTop: '1px solid rgba(255,255,255,0.05)', marginBottom: req.session ? '1.25rem' : 0 }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
          <CalendarDays size={13} />
          {daysLeft > 0 ? t('dRemaining', { daysLeft: daysLeft ?? '' }) : t('deadlinePassed')}
        </span>
        <span style={{ color: '#64748b' }}>
          ≤ <strong style={{ color: '#d4af37' }}>{t('etbHr', { perHour: Number(req.budget_max_per_hour) })}</strong>
        </span>
        <span style={{ color: '#64748b' }}>
          <strong style={{ color: '#94a3b8' }}>{req._count.bids}</strong>{' '}{t('bids')}
        </span>
      </div>

      {req.status === 'open' && (
        <div style={{ marginTop: '1rem' }}>
          <button
            type="button"
            onClick={cancelRequest}
            disabled={busy}
            style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.3)', color: '#f87171', borderRadius: 10, padding: '0.45rem 1rem', fontSize: '0.82rem', fontWeight: 700, cursor: busy ? 'not-allowed' : 'pointer' }}
          >
            {busy ? t('working') : t('cancelRequest')}
          </button>
        </div>
      )}

      {actionError && (
        <div role="alert" style={{ marginTop: '0.75rem', marginBottom: '0.75rem', color: '#fca5a5', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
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
          <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#94a3b8', marginBottom: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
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
              <p style={{ fontSize: '0.86rem', color: '#fbbf24', margin: 0, lineHeight: 1.5 }}>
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
              <span style={{ fontSize: '0.82rem', color: '#64748b' }}>{t('meetingLink')}</span>
              <a
                href={req.session.meeting_link}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
                  color: '#34d399', fontSize: '0.88rem', fontWeight: 600,
                  textDecoration: 'none', background: 'rgba(16,185,129,0.1)',
                  border: '1px solid rgba(16,185,129,0.25)', borderRadius: 8,
                  padding: '0.3rem 0.75rem',
                }}
              >
                <Link2 size={12} />{' '}{t('joinSession')}
              </a>
            </div>
          ) : req.session.status === 'scheduled' ? (
            <p style={{ fontSize: '0.85rem', color: '#64748b', margin: 0 }}>
              {t('waitingForInstructorTo')}
            </p>
          ) : null}

          {req.session.status === 'helper_completed' && (
            <div style={{ marginTop: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              <p style={{ fontSize: '0.85rem', color: '#fbbf24', margin: 0, lineHeight: 1.5 }}>
                {t('helperMarkedComplete', { hours: Number(req.session.actual_hours ?? 0) })}
              </p>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button type="button" className="btn-primary" disabled={busy} onClick={() => confirmSession(true)} style={{ padding: '0.45rem 1rem', fontSize: '0.82rem', fontWeight: 700 }}>
                  {t('confirmSession')}
                </button>
                <button type="button" disabled={busy} onClick={() => confirmSession(false)} style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.3)', color: '#f87171', borderRadius: 10, padding: '0.45rem 1rem', fontSize: '0.82rem', fontWeight: 700, cursor: busy ? 'not-allowed' : 'pointer' }}>
                  {t('disputeSession')}
                </button>
              </div>
            </div>
          )}

          {req.session.status === 'disputed' && (
            <p style={{ marginTop: '0.75rem', fontSize: '0.85rem', color: '#f87171', marginBottom: 0 }}>
              {t('disputeUnderReview')}
            </p>
          )}

          {req.session.status === 'completed' && (
            <div style={{ marginTop: '0.75rem', display: 'flex', gap: '1.5rem', flexWrap: 'wrap', fontSize: '0.82rem' }}>
              <span style={{ color: '#64748b' }}>
                {t('actualHours')}{' '}<strong style={{ color: '#818cf8' }}>{req.session.actual_hours}h</strong>
              </span>
              {req.session.completed_at && (
                <span style={{ color: '#64748b' }}>
                  {t('completed')}{' '}<strong style={{ color: '#94a3b8' }}>{format.dateTime(new Date(req.session.completed_at), { dateStyle: 'medium' })}</strong>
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
    { id: 'all',         label: `All (${counts.all})`,                  color: '#94a3b8' },
    { id: 'open',        label: `Open (${counts.open})`,                color: '#10b981' },
    { id: 'in_progress', label: `In Progress (${counts.in_progress})`,  color: '#f59e0b' },
    { id: 'completed',   label: `Completed (${counts.completed})`,      color: '#818cf8' },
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
                  <Link href="/help-requests" style={{ color: '#64748b', textDecoration: 'none', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                    <BookOpen size={14} />{' '}{t('helpRequests')}
                  </Link>
                  <ChevronRight className="flip-rtl" size={14} color="#334155" />
                  <span style={{ color: '#94a3b8', fontSize: '0.85rem' }}>{t('myRequests')}</span>
                </div>
                <h1 style={{ fontFamily: 'Outfit,sans-serif', fontWeight: 800, fontSize: '2.25rem', marginBottom: '0.35rem', letterSpacing: '-0.02em' }}>
                  {t('my')}{' '}<span className="gradient-text">{t('requestsSessions')}</span>
                </h1>
                <p style={{ color: '#64748b', fontSize: '0.95rem' }}>
                  {t('trackAllYourPosted')}
                </p>
              </div>

              <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                <button
                  id="my-requests-refresh"
                  onClick={load}
                  disabled={loading}
                  style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 10, padding: '0.6rem 1rem', color: '#94a3b8', cursor: loading ? 'not-allowed' : 'pointer', fontSize: '0.85rem', fontWeight: 600 }}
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
              <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap', padding: '1rem 0', borderTop: '1px solid rgba(255,255,255,0.05)' }}>
                {[
                  { label: 'Total Requests',       value: counts.all,         color: '#94a3b8' },
                  { label: 'Open For Bidding',     value: counts.open,        color: '#10b981' },
                  { label: 'In Progress Sessions', value: counts.in_progress, color: '#f59e0b' },
                  { label: 'Completed',            value: counts.completed,   color: '#818cf8' },
                ].map(s => (
                  <div key={s.label} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem' }}>
                    <span style={{ fontWeight: 800, color: s.color, fontSize: '1.1rem' }}>{s.value}</span>
                    <span style={{ color: '#64748b' }}>{s.label}</span>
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
                    color: filter === f.id ? f.color : '#475569',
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
            <div style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: 12, padding: '0.875rem 1.25rem', color: '#fca5a5', marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem' }}>
              <AlertTriangle size={16} /> {error}
            </div>
          )}

          {loading && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} style={{ background: 'rgba(15,23,42,0.6)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: 20, padding: '1.75rem', height: 180 }} />
              ))}
            </div>
          )}

          {!loading && reqs.length === 0 && (
            <div style={{ background: 'rgba(15,23,42,0.6)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 24, padding: '4rem 2rem', textAlign: 'center' }}>
              <div style={{ width: 64, height: 64, borderRadius: '50%', background: 'rgba(99,102,241,0.1)', border: '1px solid rgba(99,102,241,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.25rem' }}>
                <ClipboardList size={28} color="#818cf8" />
              </div>
              <h2 style={{ fontWeight: 700, fontSize: '1.25rem', marginBottom: '0.5rem' }}>{t('noRequestsYet')}</h2>
              <p style={{ color: '#475569', fontSize: '0.9rem', maxWidth: 380, margin: '0 auto 2rem' }}>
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
            <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: 16, padding: '3rem', textAlign: 'center', color: '#475569' }}>
              {t('noRequestsFound', { filter: filter ?? '' })}
            </div>
          )}

        </div>
      </div>
      <Footer />
    </main>
  );
}
