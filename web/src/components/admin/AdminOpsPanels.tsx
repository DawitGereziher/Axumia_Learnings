'use client';

// Admin panels for refunds, review reports, booking outcomes and help-session disputes (A-06).

import React, { useCallback, useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { RefreshCw } from 'lucide-react';
import { authFetch } from '@/lib/auth';
import { responseError } from '@/lib/http';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

type Toast = (msg: string, ok?: boolean) => void;

async function call(path: string, init: RequestInit | undefined, fallback: string) {
  const res = await authFetch(`${API}${path}`, init);
  if (!res.ok) {
    const body = await res.clone().json().catch(() => ({}));
    if (body?.code === 'MFA_REQUIRED') throw new Error('MFA_REQUIRED');
    throw new Error(await responseError(res, fallback));
  }
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

function jsonInit(method: string, body?: object): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  };
}

const panel: React.CSSProperties = {
  background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, overflow: 'hidden',
};
const row: React.CSSProperties = {
  padding: '0.9rem 1.25rem', borderBottom: '1px solid rgba(255,255,255,0.04)',
  display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between',
};
const empty: React.CSSProperties = {
  padding: '3rem', textAlign: 'center', background: 'var(--card-bg)', borderRadius: 16,
  border: '1px solid var(--card-border)', color: 'var(--text-muted)',
};
const input: React.CSSProperties = {
  padding: '0.65rem 0.9rem', background: 'var(--overlay-1)', border: '1px solid var(--card-border)',
  borderRadius: 10, color: 'var(--text-primary)', outline: 'none', fontSize: '0.88rem',
};
const label: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: '0.3rem', fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 600 };

function btn(kind: 'ok' | 'warn' | 'danger' | 'plain'): React.CSSProperties {
  const map = {
    ok: { background: '#10b981', border: 'none', color: '#fff' },
    warn: { background: 'rgba(245,158,11,0.2)', border: '1px solid rgba(245,158,11,0.4)', color: 'var(--warning)' },
    danger: { background: 'rgba(239,68,68,0.2)', border: '1px solid rgba(239,68,68,0.4)', color: 'var(--error)' },
    plain: { background: 'var(--overlay-1)', border: '1px solid var(--card-border)', color: 'var(--text-secondary)' },
  } as const;
  return { ...map[kind], padding: '0.4rem 0.75rem', borderRadius: 8, fontWeight: 700, fontSize: '0.78rem', cursor: 'pointer' };
}

function Header({ title, onRefresh }: { title: string; onRefresh?: () => void }) {
  const t = useTranslations('pages.admin.ops');
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', gap: '1rem', flexWrap: 'wrap' }}>
      <h2 style={{ fontWeight: 800, fontSize: '1.25rem', margin: 0 }}>{title}</h2>
      {onRefresh && (
        <button type="button" onClick={onRefresh} style={{ ...btn('plain'), display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
          <RefreshCw size={13} /> {t('refresh')}
        </button>
      )}
    </div>
  );
}

function useErrorText() {
  const t = useTranslations('pages.admin.ops');
  return (e: unknown) => {
    const msg = e instanceof Error ? e.message : '';
    return msg === 'MFA_REQUIRED' ? t('mfaRequired') : msg || t('actionFailed');
  };
}

// ── Refunds ──────────────────────────────────────────────────────────────────

interface RefundRow {
  id: string;
  transaction_id: string;
  amount: string | number;
  currency: string;
  reason: string;
  status: string;
  failure_reason: string | null;
  created_at: string;
}

export function RefundsPanel({ showToast }: { showToast: Toast }) {
  const t = useTranslations('pages.admin.ops');
  const format = useFormatter();
  const errorText = useErrorText();
  const [rows, setRows] = useState<RefundRow[]>([]);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [txId, setTxId] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = status ? `?status=${encodeURIComponent(status)}` : '';
      setRows((await call(`/api/admin/finance/refunds${qs}`, undefined, t('loadFailed'))) || []);
    } catch (e) {
      showToast(errorText(e), false);
    } finally {
      setLoading(false);
    }
  }, [status, showToast, t]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { queueMicrotask(() => { void load(); }); }, [load]);

  const retry = async (id: string) => {
    setBusy(id);
    try {
      await call(`/api/admin/finance/refunds/${id}/retry`, jsonInit('POST'), t('actionFailed'));
      showToast(t('refundRetried'));
      void load();
    } catch (e) { showToast(errorText(e), false); }
    finally { setBusy(null); }
  };

  const issue = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = txId.trim();
    if (!id) return;
    const value = amount.trim() ? Number(amount) : undefined;
    if (value !== undefined && !(value > 0)) { showToast(t('invalidAmount'), false); return; }
    if (!confirm(value ? t('refundConfirmPartial', { amount: value }) : t('refundConfirmFull'))) return;
    setBusy('issue');
    try {
      await call(
        `/api/admin/finance/transactions/${encodeURIComponent(id)}/refunds`,
        jsonInit('POST', { ...(value ? { amount: value } : {}), ...(reason.trim() ? { reason: reason.trim() } : {}) }),
        t('actionFailed'),
      );
      showToast(t('refundIssued'));
      setTxId(''); setAmount(''); setReason('');
      void load();
    } catch (err) { showToast(errorText(err), false); }
    finally { setBusy(null); }
  };

  return (
    <div>
      <Header title={t('refundsTitle')} onRefresh={load} />

      <form onSubmit={issue} style={{ ...panel, padding: '1.25rem', marginBottom: '1.25rem', display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <label style={{ ...label, flex: '2 1 260px' }}>
          {t('transactionId')}
          <input style={input} value={txId} onChange={(e) => setTxId(e.target.value)} required />
        </label>
        <label style={{ ...label, flex: '1 1 120px' }}>
          {t('amountOptional')}
          <input style={input} type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label style={{ ...label, flex: '2 1 220px' }}>
          {t('reasonOptional')}
          <input style={input} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
        </label>
        <button type="submit" disabled={busy === 'issue'} style={{ ...btn('danger'), padding: '0.65rem 1rem' }}>
          {t('issueRefund')}
        </button>
      </form>

      <div style={{ marginBottom: '1rem' }}>
        <select aria-label={t('filterByStatus')} value={status} onChange={(e) => setStatus(e.target.value)} style={{ ...input, background: 'var(--card-bg)' }}>
          <option value="">{t('allStatuses')}</option>
          <option value="pending">{t('refundStatus.pending')}</option>
          <option value="succeeded">{t('refundStatus.succeeded')}</option>
          <option value="failed">{t('refundStatus.failed')}</option>
        </select>
      </div>

      {loading ? null : rows.length === 0 ? (
        <div style={empty}>{t('noRefunds')}</div>
      ) : (
        <div style={panel}>
          {rows.map((r) => (
            <div key={r.id} style={row}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 800, color: 'var(--gold)' }}>{Number(r.amount).toLocaleString()} {r.currency}</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{r.reason}</div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontFamily: 'monospace' }}>{r.transaction_id}</div>
                {r.failure_reason && <div style={{ fontSize: '0.78rem', color: 'var(--error)' }}>{r.failure_reason}</div>}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{format.dateTime(new Date(r.created_at), { dateStyle: 'medium', timeStyle: 'short' })}</span>
                <span style={{ fontSize: '0.75rem', fontWeight: 700, color: r.status === 'succeeded' ? '#34d399' : r.status === 'failed' ? '#ef4444' : '#f59e0b' }}>
                  {t.has(`refundStatus.${r.status}`) ? t(`refundStatus.${r.status}`) : r.status}
                </span>
                {r.status === 'failed' && (
                  <button type="button" disabled={busy === r.id} onClick={() => retry(r.id)} style={btn('warn')}>
                    {t('retry')}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Review reports ───────────────────────────────────────────────────────────

interface ReportRow {
  id: string;
  reason: string;
  description: string | null;
  created_at: string;
  review: {
    id: string;
    title: string | null;
    comment: string | null;
    overall_rating: number;
    user: { first_name: string | null; last_name: string | null; email: string } | null;
    course: { id: string; title: string } | null;
  } | null;
  reporter: { first_name: string | null; last_name: string | null; email: string } | null;
}

export function ReviewReportsPanel({ showToast }: { showToast: Toast }) {
  const t = useTranslations('pages.admin.ops');
  const format = useFormatter();
  const errorText = useErrorText();
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows((await call('/api/reviews/admin/reports/pending', undefined, t('loadFailed'))) || []);
    } catch (e) {
      showToast(errorText(e), false);
    } finally {
      setLoading(false);
    }
  }, [showToast, t]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { queueMicrotask(() => { void load(); }); }, [load]);

  const decide = async (report: ReportRow, outcome: 'hide' | 'dismiss') => {
    if (outcome === 'hide' && !confirm(t('hideReviewConfirm'))) return;
    setBusy(report.id);
    try {
      if (outcome === 'hide' && report.review) {
        await call(`/api/reviews/${report.review.id}/moderate`, jsonInit('POST', { action: 'hide' }), t('actionFailed'));
      }
      await call(
        `/api/reviews/admin/reports/${report.id}/review`,
        jsonInit('POST', outcome === 'hide'
          ? { status: 'resolved', resolution: 'Review hidden' }
          : { status: 'rejected', resolution: 'Report dismissed' }),
        t('actionFailed'),
      );
      showToast(outcome === 'hide' ? t('reviewHidden') : t('reportDismissed'));
      setRows((prev) => prev.filter((r) => r.id !== report.id));
    } catch (e) { showToast(errorText(e), false); }
    finally { setBusy(null); }
  };

  const name = (p: { first_name: string | null; last_name: string | null; email: string } | null) =>
    p ? ([p.first_name, p.last_name].filter(Boolean).join(' ') || p.email) : '—';

  return (
    <div>
      <Header title={t('reportsTitle')} onRefresh={load} />
      {loading ? null : rows.length === 0 ? (
        <div style={empty}>{t('noReports')}</div>
      ) : (
        <div style={panel}>
          {rows.map((r) => (
            <div key={r.id} style={{ ...row, alignItems: 'flex-start' }}>
              <div style={{ flex: '1 1 320px', minWidth: 0 }}>
                <div style={{ fontSize: '0.75rem', color: 'var(--warning)', fontWeight: 700, textTransform: 'uppercase' }}>{r.reason}</div>
                {r.description && <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>{r.description}</div>}
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                  {t('reportedBy', { name: name(r.reporter) })} · {format.dateTime(new Date(r.created_at), { dateStyle: 'medium' })}
                </div>
                {r.review && (
                  <div style={{ marginTop: '0.6rem', padding: '0.6rem 0.8rem', background: 'var(--overlay-1)', borderRadius: 8, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                    <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                      {'★'.repeat(Math.max(0, Math.min(5, r.review.overall_rating)))} {r.review.title || ''}
                    </div>
                    {r.review.comment && <div style={{ marginTop: '0.25rem' }}>{r.review.comment}</div>}
                    <div style={{ marginTop: '0.25rem', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      {t('reviewBy', { name: name(r.review.user), course: r.review.course?.title ?? '—' })}
                    </div>
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', gap: '0.4rem' }}>
                <button type="button" disabled={busy === r.id || !r.review} onClick={() => decide(r, 'hide')} style={btn('danger')}>
                  {t('hideReview')}
                </button>
                <button type="button" disabled={busy === r.id} onClick={() => decide(r, 'dismiss')} style={btn('plain')}>
                  {t('dismissReport')}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Booking outcomes ─────────────────────────────────────────────────────────

interface AdminBookingRow {
  id: string;
  status: string;
  slot: { starts_at: string; ends_at: string; session_type?: string } | null;
  student: { first_name: string | null; last_name: string | null; email: string } | null;
  instructor: { user: { first_name: string | null; last_name: string | null } | null } | null;
}

function personName(p: { first_name: string | null; last_name: string | null } | null | undefined) {
  return [p?.first_name, p?.last_name].filter(Boolean).join(' ') || '—';
}

/** Confirmed bookings, where the admin records what happened. */
export function BookingOutcomePanel({ showToast }: { showToast: Toast }) {
  const t = useTranslations('pages.admin.ops');
  const format = useFormatter();
  const errorText = useErrorText();
  const [rows, setRows] = useState<AdminBookingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await call('/api/bookings/admin?status=confirmed', undefined, t('loadFailed'));
      setRows(data?.items ?? []);
    } catch (e) { showToast(errorText(e), false); }
    finally { setLoading(false); }
  }, [t, showToast, errorText]);

  useEffect(() => { void load(); }, [load]);

  const act = async (id: string, action: 'complete' | 'no-show-instructor' | 'no-show-student') => {
    const confirmText = action === 'complete'
      ? t('completeConfirm')
      : action === 'no-show-instructor' ? t('noShowInstructorConfirm') : t('noShowStudentConfirm');
    if (!confirm(confirmText)) return;
    setBusy(id);
    try {
      if (action === 'complete') {
        await call(`/api/bookings/${encodeURIComponent(id)}/complete`, jsonInit('PATCH'), t('actionFailed'));
      } else {
        await call(
          `/api/bookings/${encodeURIComponent(id)}/no-show`,
          jsonInit('PATCH', { who: action === 'no-show-instructor' ? 'instructor' : 'student' }),
          t('actionFailed'),
        );
      }
      showToast(t('bookingUpdated'));
      setRows((r) => r.filter((b) => b.id !== id));
    } catch (e) { showToast(errorText(e), false); }
    finally { setBusy(null); }
  };

  return (
    <div>
      <Header title={t('bookingsTitle')} onRefresh={load} />
      <p style={{ margin: '0 0 1rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{t('bookingsHelp')}</p>
      {loading ? null : rows.length === 0 ? (
        <div style={empty}>{t('noConfirmedBookings')}</div>
      ) : (
        <div style={panel}>
          {rows.map((b) => (
            <div key={b.id} style={row}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', fontSize: '0.85rem' }}>
                <strong>{personName(b.instructor?.user)} · {personName(b.student)}</strong>
                <span style={{ color: 'var(--text-secondary)' }}>
                  {b.slot ? format.dateTime(new Date(b.slot.starts_at), { dateStyle: 'medium', timeStyle: 'short' }) : '—'}
                  {b.student?.email ? ` · ${b.student.email}` : ''}
                </span>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button type="button" disabled={busy === b.id} onClick={() => act(b.id, 'complete')} style={btn('ok')}>{t('markCompleted')}</button>
                <button type="button" disabled={busy === b.id} onClick={() => act(b.id, 'no-show-instructor')} style={btn('danger')}>{t('instructorNoShow')}</button>
                <button type="button" disabled={busy === b.id} onClick={() => act(b.id, 'no-show-student')} style={btn('warn')}>{t('studentNoShow')}</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Help-session disputes ────────────────────────────────────────────────────

interface HelpRequestRow {
  id: string;
  title: string;
  student: { first_name: string | null; last_name: string | null; email: string } | null;
  session: {
    id: string;
    status: string;
    actual_hours: string | number | null;
    transaction?: { amount: string | number; currency: string } | null;
  } | null;
}

export function HelpDisputesPanel({ showToast }: { showToast: Toast }) {
  const t = useTranslations('pages.admin.ops');
  const errorText = useErrorText();
  const [rows, setRows] = useState<HelpRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const all: HelpRequestRow[] = (await call('/api/help-requests/admin/all', undefined, t('loadFailed'))) || [];
      setRows(all.filter((r) => r.session?.status === 'disputed'));
    } catch (e) {
      showToast(errorText(e), false);
    } finally {
      setLoading(false);
    }
  }, [showToast, t]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { queueMicrotask(() => { void load(); }); }, [load]);

  const resolve = async (r: HelpRequestRow, outcome: 'release' | 'refund') => {
    if (!r.session) return;
    if (!confirm(outcome === 'release' ? t('releaseConfirm') : t('refundStudentConfirm'))) return;
    setBusy(r.session.id);
    try {
      const note = notes[r.session.id]?.trim();
      await call(
        `/api/help-requests/admin/sessions/${r.session.id}/resolve`,
        jsonInit('POST', { outcome, ...(note ? { note } : {}) }),
        t('actionFailed'),
      );
      showToast(t('disputeResolved'));
      setRows((prev) => prev.filter((x) => x.id !== r.id));
    } catch (e) { showToast(errorText(e), false); }
    finally { setBusy(null); }
  };

  return (
    <div>
      <Header title={t('disputesTitle')} onRefresh={load} />
      {loading ? null : rows.length === 0 ? (
        <div style={empty}>{t('noDisputes')}</div>
      ) : (
        <div style={panel}>
          {rows.map((r) => r.session && (
            <div key={r.id} style={{ ...row, alignItems: 'flex-start' }}>
              <div style={{ flex: '1 1 300px', minWidth: 0 }}>
                <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{r.title}</div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  {r.student ? ([r.student.first_name, r.student.last_name].filter(Boolean).join(' ') || r.student.email) : '—'}
                  {r.session.actual_hours != null && ` · ${t('hours', { hours: Number(r.session.actual_hours) })}`}
                  {r.session.transaction && ` · ${Number(r.session.transaction.amount).toLocaleString()} ${r.session.transaction.currency}`}
                </div>
                <label style={{ ...label, marginTop: '0.6rem' }}>
                  {t('noteOptional')}
                  <input
                    style={input}
                    maxLength={500}
                    value={notes[r.session.id] ?? ''}
                    onChange={(e) => setNotes((prev) => ({ ...prev, [r.session!.id]: e.target.value }))}
                  />
                </label>
              </div>
              <div style={{ display: 'flex', gap: '0.4rem' }}>
                <button type="button" disabled={busy === r.session.id} onClick={() => resolve(r, 'release')} style={btn('ok')}>
                  {t('payHelper')}
                </button>
                <button type="button" disabled={busy === r.session.id} onClick={() => resolve(r, 'refund')} style={btn('danger')}>
                  {t('refundStudent')}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
