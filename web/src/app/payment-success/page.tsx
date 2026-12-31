'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { useSearchParams } from 'next/navigation';
import { authFetch } from '@/lib/auth';
import { Loader2, CheckCircle2, XCircle, AlertTriangle, ShieldCheck, ArrowRight, BookOpen, Calendar, HelpCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

function PaymentSuccessContent() {
  const t = useTranslations('pages.paymentSuccess');
  const searchParams = useSearchParams();
  const ref = searchParams?.get('ref') || searchParams?.get('tx_ref') || '';
  const [status, setStatus] = useState<'loading' | 'paid' | 'pending' | 'failed' | 'not_found'>('loading');
  const [verified, setVerified] = useState(false);
  const [rawStatus, setRawStatus] = useState('');
  const [courseSlug, setCourseSlug] = useState<string | null>(null);
  const [entityType, setEntityType] = useState<string | null>(null);
  const [entityId, setEntityId] = useState<string | null>(null);
  const [amount, setAmount] = useState<number | null>(null);
  const [itemTitle, setItemTitle] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ id: string; number: string } | null>(null);

  useEffect(() => {
    if (!ref) {
      setStatus('not_found');
      return;
    }

    const verifyPayment = async () => {
      try {
        const response = await authFetch(`${API}/api/payments/verify/${encodeURIComponent(ref)}`);
        if (!response.ok) {
          setStatus(response.status === 404 ? 'not_found' : 'failed');
          return;
        }
        const data = await response.json();

        // Success only for a paid transaction; abandoned, expired, refunded or unknown states are not (C-09).
        const raw = typeof data.status === 'string' ? data.status : '';
        setRawStatus(raw);
        setStatus(raw === 'paid' ? 'paid' : raw === 'pending' ? 'pending' : raw === 'not_found' ? 'not_found' : 'failed');
        setVerified(data.verified || false);
        if (data.courseSlug) setCourseSlug(data.courseSlug);
        if (data.entityType) setEntityType(data.entityType);
        if (data.entityId) setEntityId(data.entityId);
        if (data.amount !== undefined) setAmount(Number(data.amount));
        if (data.itemTitle) setItemTitle(data.itemTitle);
        if (data.receipt?.id) setReceipt(data.receipt);
      } catch {
        setStatus('failed');
      }
    };

    verifyPayment();

    // Poll every 3 seconds for up to 30 seconds if payment is pending
    const interval = setInterval(() => {
      if (status === 'pending') {
        verifyPayment();
      } else {
        clearInterval(interval);
      }
    }, 3000);

    const timeout = setTimeout(() => clearInterval(interval), 30000);

    return () => {
      clearInterval(interval);
      clearTimeout(timeout);
    };
  }, [ref, status]);

  // Infer context: prefer entityType from API, fall back to tx_ref prefix
  const isCourse      = entityType === 'course'      || (!entityType && !ref.startsWith('h') && !ref.startsWith('b'));
  const isHelpSession = entityType === 'help_session' || ref.startsWith('h');
  const isBooking     = entityType === 'booking'     || ref.startsWith('b');

  const defaultReturnUrl = isCourse
    ? (courseSlug ? `/courses/${courseSlug}` : '/courses')
    : isBooking
    ? '/dashboard'
    : '/help-requests/mine';

  const defaultReturnLabel = isCourse
    ? 'Browse Courses'
    : isBooking
    ? 'View My Bookings'
    : 'View My Requests';

  if (status === 'loading') {
    return (
      <div className="card" style={{ maxWidth: 540, margin: '0 auto', padding: '3.5rem 2.5rem', textAlign: 'center', background: 'var(--card-bg)', borderRadius: 24, border: '1px solid var(--card-border)' }}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '1.5rem' }}>
          <Loader2 size={48} className="animate-spin" style={{ color: 'var(--success)' }} />
        </div>
        <h1 style={{ fontFamily: 'Outfit, sans-serif', fontWeight: 700, fontSize: '1.6rem', marginBottom: '0.5rem', color: 'var(--text-primary)' }}>
          {t('verifyingPayment')}
        </h1>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem', lineHeight: 1.6 }}>
          {t('connectingWithThePayment')}
        </p>
      </div>
    );
  }

  if (status === 'failed' || status === 'not_found') {
    return (
      <div className="card" style={{ maxWidth: 540, margin: '0 auto', padding: '3.5rem 2.5rem', textAlign: 'center', background: 'var(--card-bg)', borderRadius: 24, border: '1px solid rgba(239,68,68,0.25)' }}>
        <div style={{
          width: 72, height: 72, borderRadius: '50%',
          background: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.3)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: 'var(--error)', margin: '0 auto 1.5rem',
        }}>
          <XCircle size={36} />
        </div>

        <h1 style={{ fontFamily: 'Outfit, sans-serif', fontWeight: 700, fontSize: '1.75rem', marginBottom: '0.5rem', color: 'var(--text-primary)' }}>
          {t('paymentUnsuccessful')}
        </h1>

        <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem', marginBottom: '1.5rem', lineHeight: 1.6 }}>
          {status === 'not_found'
            ? t('weCouldNotLocate')
            : rawStatus === 'refunded'
            ? t('paymentRefunded')
            : t('yourPaymentCouldNot')}
        </p>

        {ref && (
          <div style={{ background: 'var(--overlay-1)', borderRadius: 10, padding: '0.6rem 1rem', fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '2rem' }}>
            {t('reference')}{' '}<span style={{ color: 'var(--text-secondary)', fontFamily: 'monospace' }}>{ref}</span>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <Link href={defaultReturnUrl} className="btn-primary" style={{ display: 'block', width: '100%', textDecoration: 'none', padding: '0.85rem' }}>
            {defaultReturnLabel}
          </Link>
          <Link href="/" className="btn-ghost" style={{ display: 'block', textDecoration: 'none', fontSize: '0.88rem' }}>
            {t('backToHome')}
          </Link>
        </div>
      </div>
    );
  }

  if (status === 'pending') {
    return (
      <div className="card" style={{ maxWidth: 540, margin: '0 auto', padding: '3.5rem 2.5rem', textAlign: 'center', background: 'var(--card-bg)', borderRadius: 24, border: '1px solid rgba(245,158,11,0.25)' }}>
        <div style={{
          width: 72, height: 72, borderRadius: '50%',
          background: 'rgba(245,158,11,0.15)', border: '1px solid rgba(245,158,11,0.3)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: 'var(--warning)', margin: '0 auto 1.5rem',
        }}>
          <AlertTriangle size={34} />
        </div>

        <h1 style={{ fontFamily: 'Outfit, sans-serif', fontWeight: 700, fontSize: '1.6rem', marginBottom: '0.5rem', color: 'var(--text-primary)' }}>
          {t('paymentInProgress')}
        </h1>

        <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem', marginBottom: '1.5rem', lineHeight: 1.6 }}>
          {t('weAreWaitingFor')}
        </p>

        {ref && (
          <div style={{ background: 'var(--overlay-1)', borderRadius: 10, padding: '0.6rem 1rem', fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '2rem' }}>
            {t('reference')}{' '}<span style={{ color: 'var(--text-secondary)', fontFamily: 'monospace' }}>{ref}</span>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <button
            onClick={() => window.location.reload()}
            className="btn-ghost"
            style={{ display: 'block', width: '100%', padding: '0.75rem 1rem', fontSize: '0.9rem' }}
          >
            {t('refreshStatus')}
          </button>
          <Link href={defaultReturnUrl} className="btn-ghost" style={{ display: 'block', textDecoration: 'none', fontSize: '0.88rem' }}>
            {defaultReturnLabel}
          </Link>
        </div>
      </div>
    );
  }

  // ── Successful Payment ────────────────────────────────────────────────────────
  return (
    <div className="card" style={{ maxWidth: 560, margin: '0 auto', padding: '3.5rem 2.5rem', textAlign: 'center', background: 'var(--card-bg)', borderRadius: 24, border: '1px solid rgba(16,185,129,0.3)' }}>
      <div style={{
        width: 76, height: 76, borderRadius: '50%',
        background: 'rgba(16,185,129,0.15)', border: '1px solid rgba(16,185,129,0.35)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: 'var(--success)', margin: '0 auto 1.5rem',
      }}>
        <CheckCircle2 size={38} />
      </div>

      <div style={{
        display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
        background: 'rgba(16,185,129,0.12)', border: '1px solid rgba(16,185,129,0.25)',
        color: 'var(--success)', fontSize: '0.75rem', fontWeight: 700, padding: '0.25rem 0.75rem',
        borderRadius: 999, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '1rem',
      }}>
        <ShieldCheck size={13} />{' '}{t('paymentConfirmed')}
      </div>

      <h1 style={{ fontFamily: 'Outfit, sans-serif', fontWeight: 800, fontSize: '2rem', marginBottom: '0.5rem', color: 'var(--text-primary)' }}>
        {t('paymentSuccessful')}
      </h1>

      <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem', marginBottom: '1.75rem', lineHeight: 1.6 }}>
        {isHelpSession
          ? t('yourEscrowPaymentHas')
          : isBooking
          ? t('your1On1')
          : t('yourCourseEnrollmentIs')}
      </p>

      {/* Payment Summary Box */}
      <div style={{
        background: 'var(--overlay-1)',
        border: '1px solid var(--card-border)',
        borderRadius: 16,
        padding: '1.25rem',
        marginBottom: '2rem',
        textAlign: 'start',
      }}>
        {itemTitle && (
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.6rem', fontSize: '0.88rem' }}>
            <span style={{ color: 'var(--text-muted)' }}>{t('item')}</span>
            <span style={{ color: 'var(--text-primary)', fontWeight: 600, maxWidth: '65%', textAlign: 'end' }}>{itemTitle}</span>
          </div>
        )}
        {amount !== null && amount > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.6rem', fontSize: '0.88rem' }}>
            <span style={{ color: 'var(--text-muted)' }}>{t('amountPaid')}</span>
            <span style={{ color: 'var(--success)', fontWeight: 700 }}>{t('etb', { amount: Number(amount) })}</span>
          </div>
        )}
        {ref && (
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
            <span style={{ color: 'var(--text-muted)' }}>{t('referenceId')}</span>
            <span style={{ color: 'var(--text-secondary)', fontFamily: 'monospace' }}>{ref}</span>
          </div>
        )}
        {receipt && (
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', marginTop: '0.6rem' }}>
            <span style={{ color: 'var(--text-muted)' }}>{t('receipt')}</span>
            <Link href={`/receipts/${receipt.id}`} style={{ color: 'var(--success)', fontFamily: 'monospace' }}>
              {receipt.number}
            </Link>
          </div>
        )}
      </div>

      {/* Escrow safety badge for help sessions */}
      {isHelpSession && (
        <div style={{
          background: 'rgba(99,102,241,0.08)',
          border: '1px solid rgba(99,102,241,0.25)',
          borderRadius: 12,
          padding: '0.85rem 1rem',
          fontSize: '0.82rem',
          color: 'var(--highlight-text)',
          textAlign: 'start',
          marginBottom: '2rem',
          display: 'flex',
          gap: '0.75rem',
          alignItems: 'flex-start',
        }}>
          <ShieldCheck size={18} style={{ flexShrink: 0, marginTop: 2, color: 'var(--success)' }} />
          <span>
            <strong>{t('heldUntilTheSession')}</strong>{' '}{t('axumiaHoldsYourPayment')}
          </span>
        </div>
      )}

      {/* Contextual Action Buttons */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
        {isCourse && (
          courseSlug ? (
            <Link
              href={`/courses/${courseSlug}/learn`}
              className="btn-primary"
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem',
                width: '100%', textDecoration: 'none', padding: '0.9rem', fontSize: '1rem', fontWeight: 700,
              }}
            >
              <BookOpen size={18} />{' '}{t('startLearningNow')}{' '}<ArrowRight className="flip-rtl" size={16} />
            </Link>
          ) : (
            <Link
              href="/dashboard"
              className="btn-primary"
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem',
                width: '100%', textDecoration: 'none', padding: '0.9rem', fontSize: '1rem', fontWeight: 700,
              }}
            >
              <BookOpen size={18} />{' '}{t('goToMyCourses')}{' '}<ArrowRight className="flip-rtl" size={16} />
            </Link>
          )
        )}

        {isBooking && (
          <Link
            href="/dashboard"
            className="btn-primary"
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem',
              width: '100%', textDecoration: 'none', padding: '0.9rem', fontSize: '1rem', fontWeight: 700,
            }}
          >
            <Calendar size={18} />{' '}{t('viewMyBookings')}{' '}<ArrowRight className="flip-rtl" size={16} />
          </Link>
        )}

        {isHelpSession && (
          <Link
            href="/help-requests/mine"
            className="btn-primary"
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem',
              width: '100%', textDecoration: 'none', padding: '0.9rem', fontSize: '1rem', fontWeight: 700,
            }}
          >
            <HelpCircle size={18} />{' '}{t('viewMyHelpRequests')}{' '}<ArrowRight className="flip-rtl" size={16} />
          </Link>
        )}

        {isCourse && courseSlug && (
          <Link
            href={`/courses/${courseSlug}`}
            className="btn-ghost"
            style={{ display: 'block', textDecoration: 'none', fontSize: '0.88rem' }}
          >
            {t('viewCourseSyllabus')}
          </Link>
        )}

        <Link
          href="/"
          className="btn-ghost"
          style={{ display: 'block', textDecoration: 'none', fontSize: '0.88rem', color: 'var(--text-muted)' }}
        >
          {t('returnToHome')}
        </Link>
      </div>
    </div>
  );
}

export default function PaymentSuccessPage() {
  const t = useTranslations('pages.paymentSuccess');
  return (
    <main style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <Navbar />
      <div style={{ paddingTop: '120px', flex: 1, paddingBottom: '4rem', background: 'radial-gradient(ellipse 60% 40% at 50% 20%, rgba(16,185,129,0.1) 0%, transparent 60%)' }}>
        <div className="container section">
          <Suspense fallback={
            <div style={{ textAlign: 'center', padding: '4rem', color: 'var(--text-muted)' }}>
              <Loader2 size={36} className="animate-spin" style={{ margin: '0 auto 1rem', color: 'var(--success)' }} />
              <p>{t('loadingPaymentStatus')}</p>
            </div>
          }>
            <PaymentSuccessContent />
          </Suspense>
        </div>
      </div>
      <Footer />
    </main>
  );
}
