'use client';

import React, { useState, useEffect } from 'react';
import { authFetch, hasSession } from '@/lib/auth';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import {
  DollarSign,
  TrendingUp,
  CreditCard,
  Clock,
  CheckCircle2,
  AlertCircle,
  ArrowUpRight,
  Sparkles,
  Building2,
  Smartphone,
  ChevronRight,
  ShieldCheck,
} from 'lucide-react';
import { useTranslations, useFormatter } from 'next-intl';
import { useModal } from '@/lib/useModal';
import EarningsReport from '@/components/instructor/EarningsReport';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

export default function InstructorEarningsPage() {
  const format = useFormatter();
  const t = useTranslations('pages.instructorEarnings');
  const { user } = useAuth();
  const [earningsData, setEarningsData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [showPayoutModal, setShowPayoutModal] = useState(false);
  const modalRef = useModal(!!(showPayoutModal), () => { setShowPayoutModal(false); });

  // Form state
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('telebirr');
  const [accountDetails, setAccountDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  // A payout to a destination you haven't used before needs the code we email you.
  const [needsCode, setNeedsCode] = useState(false);
  const [confirmCode, setConfirmCode] = useState('');

  const fetchEarnings = () => {
    const signedIn = hasSession();
    if (!signedIn) return;
    setLoading(true);

    authFetch(`${API}/api/payments/instructor/earnings`, {
          })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) setEarningsData(data);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchEarnings();
  }, []);

  const handleRequestPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    const signedIn = hasSession();
    if (!signedIn) return;

    const reqAmount = Number(amount);
    if (!reqAmount || reqAmount <= 0) {
      setErrorMsg(t('pleaseEnterAValid'));
      return;
    }

    if (reqAmount > (earningsData?.availableBalance || 0)) {
      setErrorMsg(t('amountExceedsAvailableBalance', { earningsDataAvailableBalance: Number(earningsData?.availableBalance || 0) }));
      return;
    }

    if (!accountDetails.trim()) {
      setErrorMsg(t('pleaseEnterYourAccount'));
      return;
    }

    setSubmitting(true);
    try {
      const res = await authFetch(`${API}/api/payments/instructor/payout-request`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: reqAmount,
          method,
          account_details: accountDetails.trim(),
          ...(needsCode && confirmCode.trim() ? { confirmation_code: confirmCode.trim() } : {}),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.status === 428 && data.code === 'DESTINATION_CONFIRMATION_REQUIRED') {
        setNeedsCode(true);
        setErrorMsg(t('newDestinationCodeSent'));
        return;
      }
      if (!res.ok) {
        throw new Error(
          data.code === 'MFA_REQUIRED'
            ? t('payoutsNeedTwoStep')
            : data.message || t('failedToSubmitPayout'),
        );
      }

      setSuccessMsg(t('payoutRequestSubmittedSuccessfully'));
      setAmount('');
      setAccountDetails('');
      setNeedsCode(false);
      setConfirmCode('');
      setShowPayoutModal(false);
      fetchEarnings();
    } catch (err: any) {
      setErrorMsg(err.message || t('failedToRequestPayout'));
    } finally {
      setSubmitting(false);
    }
  };

  const grossEarned = earningsData?.grossEarned || 0;
  const platformFees = earningsData?.platformFees || 0;
  const netEarned = earningsData?.netEarned || 0;
  const totalPaidOut = earningsData?.totalPaidOut || 0;
  const pendingPayouts = earningsData?.totalPendingPayouts || 0;
  const availableBalance = earningsData?.availableBalance || 0;
  const heldBalance = earningsData?.heldBalance || 0;

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-primary)', color: 'var(--text-primary)', display: 'flex', flexDirection: 'column' }}>
      <Navbar />

      <main id="main-content" tabIndex={-1} style={{ flex: 1 }}>
      {/* ── Header ──────────────────────────────────────────────────────── */}
      <div style={{
        paddingTop: 90, paddingBottom: '2.5rem',
        background: 'linear-gradient(180deg, rgba(16,185,129,0.08) 0%, transparent 100%)',
        borderBottom: '1px solid var(--card-border)',
      }}>
        <div className="container" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1.5rem' }}>
          <div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'rgba(16,185,129,0.12)', border: '1px solid rgba(16,185,129,0.3)', borderRadius: 999, padding: '0.3rem 0.85rem', fontSize: '0.78rem', color: 'var(--success)', fontWeight: 600, marginBottom: '0.75rem' }}>
              <Sparkles size={13} />{' '}{t('instructorPortal')}
            </div>
            <h1 style={{ fontFamily: 'Outfit, sans-serif', fontWeight: 800, fontSize: 'clamp(1.8rem, 3.5vw, 2.4rem)', color: 'var(--text-primary)', margin: 0 }}>
              {t('earningsWithdrawals')}
            </h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem', marginTop: '0.35rem' }}>
              {t('trackCourseSalesRevenue')}
            </p>
          </div>

          <button
            onClick={() => setShowPayoutModal(true)}
            disabled={availableBalance <= 0}
            className="btn-primary"
            style={{
              padding: '0.85rem 1.75rem', fontSize: '0.95rem', fontWeight: 700,
              borderRadius: 14, boxShadow: '0 0 20px rgba(16,185,129,0.3)',
              background: availableBalance <= 0 ? 'rgba(255,255,255,0.1)' : 'linear-gradient(135deg, #10b981, #059669)',
              cursor: availableBalance <= 0 ? 'not-allowed' : 'pointer',
              display: 'inline-flex', alignItems: 'center', gap: '0.5rem',
            }}
          >
            <CreditCard size={18} />{' '}{t('requestPayout')}
          </button>
        </div>
      </div>

      {/* ── Main Content ───────────────────────────────────────────────── */}
      <div className="container" style={{ paddingTop: '2.5rem', paddingBottom: '5rem', flex: 1 }}>

        {successMsg && (
          <div style={{ background: 'rgba(16,185,129,0.15)', border: '1px solid rgba(16,185,129,0.3)', color: 'var(--success)', padding: '1rem 1.25rem', borderRadius: 14, marginBottom: '2rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <CheckCircle2 size={20} /> {successMsg}
          </div>
        )}

        {/* ── Financial Cards Grid ───────────────────────────────────────── */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1.25rem', marginBottom: '3rem' }}>
          
          {/* Available Balance */}
          <div style={{ background: 'linear-gradient(135deg, rgba(16,185,129,0.15), rgba(5,150,105,0.15))', border: '1px solid rgba(16,185,129,0.3)', borderRadius: 20, padding: '1.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--success)', marginBottom: '0.75rem' }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{t('availableBalance')}</span>
              <DollarSign size={20} />
            </div>
            <div style={{ fontSize: '2rem', fontWeight: 800, color: '#ffffff' }}>
              {format.number(Number(availableBalance))} <span style={{ fontSize: '1rem', color: 'var(--success)', fontWeight: 600 }}>{t('etb')}</span>
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.5rem' }}>
              {t('readyForWithdrawal')}
              {heldBalance > 0 && (
                <>
                  {' '}· {format.number(Number(heldBalance))}{' '}{t('etbMoreBecomesAvailable')}
                </>
              )}
            </div>
          </div>

          {/* Net Earned */}
          <div style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 20, padding: '1.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--info)', marginBottom: '0.75rem' }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{t('totalNetEarned')}</span>
              <TrendingUp size={20} />
            </div>
            <div style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--text-primary)' }}>
              {format.number(Number(netEarned))} <span style={{ fontSize: '1rem', color: 'var(--info)', fontWeight: 600 }}>{t('etb')}</span>
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.5rem' }}>{t('afterPlatformCommission')}</div>
          </div>

          {/* Paid Out */}
          <div style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 20, padding: '1.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--info)', marginBottom: '0.75rem' }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{t('totalPaidOut')}</span>
              <CheckCircle2 size={20} />
            </div>
            <div style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--text-primary)' }}>
              {format.number(Number(totalPaidOut))} <span style={{ fontSize: '1rem', color: 'var(--info)', fontWeight: 600 }}>{t('etb')}</span>
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.5rem' }}>{t('withdrawnToAccount')}</div>
          </div>

          {/* Pending Payouts */}
          <div style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 20, padding: '1.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--warning)', marginBottom: '0.75rem' }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{t('pendingPayouts')}</span>
              <Clock size={20} />
            </div>
            <div style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--text-primary)' }}>
              {format.number(Number(pendingPayouts))} <span style={{ fontSize: '1rem', color: 'var(--warning)', fontWeight: 600 }}>{t('etb')}</span>
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.5rem' }}>{t('underAdminReview')}</div>
          </div>

        </div>

        <EarningsReport />

        {/* ── Payout History & Ledger Tables ──────────────────────────────── */}
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '2rem' }}>

          {/* Payout History Table */}
          <div style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 20, padding: '1.5rem' }}>
            <h3 style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--text-primary)', marginBottom: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <CreditCard size={18} color="var(--success)" />{' '}{t('payoutRequestsHistory')}
            </h3>

            {earningsData?.payouts && earningsData.payouts.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {earningsData.payouts.map((p: any) => (
                  <div key={p.id} style={{ background: 'var(--overlay-1)', border: '1px solid var(--card-border)', borderRadius: 14, padding: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '0.95rem' }}>
                        {t('etb2', { pAmount: Number(p.amount) })}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                        {p.method?.toUpperCase()} ({p.account_details || 'N/A'}) • {format.dateTime(new Date(p.created_at), { dateStyle: 'medium' })}
                      </div>
                    </div>

                    <div>
                      <span style={{
                        padding: '0.3rem 0.75rem', borderRadius: 999, fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase',
                        background: p.status === 'paid' ? 'rgba(16,185,129,0.15)' : p.status === 'pending' ? 'rgba(245,158,11,0.15)' : 'rgba(239,68,68,0.15)',
                        color: p.status === 'paid' ? '#34d399' : p.status === 'pending' ? '#f59e0b' : '#f87171',
                        border: `1px solid ${p.status === 'paid' ? 'rgba(16,185,129,0.3)' : p.status === 'pending' ? 'rgba(245,158,11,0.3)' : 'rgba(239,68,68,0.3)'}`,
                      }}>
                        {p.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                {t('noPayoutRequestsSubmitted')}
              </div>
            )}
          </div>

          {/* Sales Ledger */}
          <div style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 20, padding: '1.5rem' }}>
            <h3 style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--text-primary)', marginBottom: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <TrendingUp size={18} color="var(--info)" />{' '}{t('recentSalesLedger')}
            </h3>

            {earningsData?.earningsLedger && earningsData.earningsLedger.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {earningsData.earningsLedger.slice(0, 8).map((item: any) => (
                  <div key={item.id} style={{ background: 'var(--overlay-1)', border: '1px solid var(--card-border)', borderRadius: 14, padding: '0.85rem 1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '0.9rem', lineClamp: 1, display: '-webkit-box', WebkitLineClamp: 1, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                        {item.title}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                        {t('student', { itemStudent: item.student ?? '', dateToLocaleDateString: format.dateTime(new Date(item.date), { dateStyle: 'medium' }) })}
                      </div>
                    </div>

                    <div style={{ textAlign: 'end' }}>
                      <div style={{ fontWeight: 800, color: 'var(--success)', fontSize: '0.92rem' }}>
                        {t('etb3', { itemNet: Number(item.net) })}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                        {t('grossEtb', { itemAmount: Number(item.amount) })}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                {t('noRecordedSalesTransactions')}
              </div>
            )}
          </div>

        </div>
      </div>

      </main>

      {/* ── Request Payout Modal ───────────────────────────────────────── */}
      {showPayoutModal && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 110,
          background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(10px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem',
        }}>
          <div ref={modalRef} role="dialog" aria-modal="true" aria-labelledby="app-instructor-earnings-modal-1-title" style={{
            background: 'var(--card-bg)', border: '1px solid var(--card-border)',
            borderRadius: 24, padding: '2rem', maxWidth: 480, width: '100%',
            boxShadow: '0 20px 50px rgba(0,0,0,0.5)',
          }}>
            <h3 id="app-instructor-earnings-modal-1-title" style={{ fontSize: '1.3rem', fontWeight: 800, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
              {t('requestInstructorPayout')}
            </h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', marginBottom: '1.5rem' }}>
              {t('availableBalance2')}{' '}<strong style={{ color: 'var(--success)' }}>{t('etb4', { availableBalance: Number(availableBalance) })}</strong>
            </p>

            {errorMsg && (
              <div role="alert" style={{ background: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.3)', color: 'var(--error)', padding: '0.75rem 1rem', borderRadius: 12, fontSize: '0.85rem', marginBottom: '1rem' }}>
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleRequestPayout} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.4rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  {t('payoutMethod')}
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.5rem' }}>
                  {[
                    { id: 'telebirr', label: 'Telebirr' },
                    { id: 'cbe_birr', label: 'CBE Birr' },
                    { id: 'bank_transfer', label: 'Bank Transfer' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => { setMethod(m.id); setNeedsCode(false); setConfirmCode(''); }}
                      style={{
                        padding: '0.65rem 0.5rem', borderRadius: 10, border: '1px solid',
                        fontSize: '0.82rem', fontWeight: method === m.id ? 700 : 500,
                        background: method === m.id ? 'rgba(16,185,129,0.15)' : 'rgba(255,255,255,0.03)',
                        borderColor: method === m.id ? 'rgba(16,185,129,0.4)' : 'rgba(255,255,255,0.08)',
                        color: method === m.id ? 'var(--success)' : 'var(--text-secondary)',
                        cursor: 'pointer', textAlign: 'center',
                      }}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="instructor-earnings-amounttowithdrawetb" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.4rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  {t('amountToWithdrawEtb')}
                </label>
                <input id="instructor-earnings-amounttowithdrawetb"
                  type="number"
                  placeholder="e.g. 5000"
                  max={availableBalance}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  style={{
                    width: '100%', padding: '0.75rem 1rem', background: 'var(--overlay-1)',
                    border: '1px solid var(--card-border)', borderRadius: 12, color: 'var(--text-primary)',
                    fontSize: '0.95rem', outline: 'none',
                  }}
                  required
                />
              </div>

              <div>
                <label htmlFor="instructor-earnings-bankaccountnumberbank" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.4rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  {method === 'bank_transfer' ? t('bankAccountNumberBank') : t('phoneWalletAccountNumber')}
                </label>
                <input id="instructor-earnings-bankaccountnumberbank"
                  type="text"
                  placeholder={method === 'telebirr' ? t('n0911223344Telebirr') : t('accountNumber')}
                  value={accountDetails}
                  onChange={(e) => { setAccountDetails(e.target.value); setNeedsCode(false); setConfirmCode(''); }}
                  style={{
                    width: '100%', padding: '0.75rem 1rem', background: 'var(--overlay-1)',
                    border: '1px solid var(--card-border)', borderRadius: 12, color: 'var(--text-primary)',
                    fontSize: '0.95rem', outline: 'none',
                  }}
                  required
                />
              </div>

              {needsCode && (
                <div>
                  <label htmlFor="instructor-earnings-confirmation-code" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.4rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    {t('confirmationCode')}
                  </label>
                  <input id="instructor-earnings-confirmation-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="\d{6}"
                    maxLength={6}
                    value={confirmCode}
                    onChange={(e) => setConfirmCode(e.target.value.replace(/\D/g, ''))}
                    required
                    aria-describedby="instructor-earnings-confirmation-hint"
                    style={{
                      width: '100%', padding: '0.75rem 1rem', background: 'var(--overlay-1)',
                      border: '1px solid var(--card-border)', borderRadius: 12, color: 'var(--text-primary)',
                      fontSize: '0.95rem', outline: 'none',
                    }}
                  />
                  <p id="instructor-earnings-confirmation-hint" style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', margin: '0.4rem 0 0' }}>
                    {t('confirmationCodeHint')}
                  </p>
                </div>
              )}

              <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => setShowPayoutModal(false)}
                  style={{ flex: 1, padding: '0.75rem', background: 'var(--overlay-1)', border: '1px solid var(--card-border)', borderRadius: 12, color: 'var(--text-secondary)', fontWeight: 600, cursor: 'pointer' }}
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="btn-primary"
                  style={{ flex: 1, padding: '0.75rem', borderRadius: 12, fontWeight: 700 }}
                >
                  {submitting ? t('submitting') : t('submitRequest')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <Footer />
    </div>
  );
}
