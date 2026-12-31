'use client';

// A printable seat invoice (phase G). The browser's print dialog saves it as a PDF.

import React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Printer } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import { birr, useOrgData } from '@/components/organisations/useOrgData';

interface Party { name: string; tin: string | null; address: string | null; vat_number?: string | null }
interface Invoice {
  number: string | null;
  organisation: string | null;
  period_start: string;
  period_end: string;
  seats: number;
  unit_price_cents: number;
  subtotal_cents: number;
  vat_rate_bp: number;
  vat_cents: number;
  total_cents: number;
  currency: string;
  buyer: Party & { months?: number };
  seller: Party | null;
  status: string;
  issued_at: string | null;
  due_on: string | null;
  paid_at: string | null;
  payment_ref: string | null;
  void_reason: string | null;
}

const cell: React.CSSProperties = { padding: '0.45rem 0.6rem', borderBottom: '1px solid var(--card-border)', textAlign: 'start' };

export default function InvoicePage() {
  const t = useTranslations('orgEnterprise');
  const f = useFormatter();
  const { id, invoiceId } = useParams<{ id: string; invoiceId: string }>();
  const { data: inv, failed, loading } = useOrgData<Invoice>(`/api/organisations/${id}/invoices/${invoiceId}`, `/organisations/${id}/billing/${invoiceId}`);

  if (loading) return <PageTemplate><LoadingState /></PageTemplate>;
  if (failed === 'denied') return <PageTemplate><p style={{ maxWidth: 700, margin: '3rem auto', padding: '0 1rem' }}>{t('denied')}</p></PageTemplate>;
  if (failed || !inv) return <PageTemplate><ErrorState /></PageTemplate>;

  const day = (d: string | null) => (d ? f.dateTime(new Date(d), { dateStyle: 'long', timeZone: 'UTC' }) : '—');
  const months = Math.max(1, Math.round(inv.subtotal_cents / Math.max(1, inv.seats * inv.unit_price_cents)));
  const party = (title: string, p: Party | null) => (
    <div>
      <h2 style={{ fontSize: '0.95rem', margin: '0 0 0.25rem' }}>{title}</h2>
      {p ? (
        <>
          <div style={{ fontWeight: 700 }}>{p.name}</div>
          {p.tin && <div>{t('tin')}: {p.tin}</div>}
          {p.vat_number && <div>{t('vatNumber')}: {p.vat_number}</div>}
          {p.address && <div>{p.address}</div>}
        </>
      ) : <div>—</div>}
    </div>
  );

  return (
    <PageTemplate>
      <div style={{ maxWidth: 800, margin: '0 auto', padding: '2rem 1rem', display: 'grid', gap: '1rem' }}>
        <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <Link href={`/organisations/${id}/billing`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)', textDecoration: 'none' }}>
            <ArrowLeft aria-hidden="true" size={16} /> {t('billingTitle')}
          </Link>
          <button type="button" className="btn-ghost" onClick={() => window.print()} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
            <Printer aria-hidden size={16} /> {t('print')}
          </button>
        </div>
        <h1 style={{ fontSize: '1.5rem', margin: 0 }}>
          {inv.vat_rate_bp > 0 ? t('taxInvoice') : t('invoice')} {inv.number ?? t('draft')}
        </h1>
        <p style={{ margin: 0 }}>{t(`invoiceStatus.${inv.status}`)}{inv.void_reason ? ` (${inv.void_reason})` : ''}</p>
        <div style={{ display: 'grid', gap: '1rem', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
          {party(t('from'), inv.seller)}
          {party(t('billedTo'), inv.buyer)}
          <div>
            <div>{t('issued')}: {day(inv.issued_at)}</div>
            <div>{t('due')}: {day(inv.due_on)}</div>
            {inv.paid_at && <div>{t('paidOn', { date: day(inv.paid_at) })}</div>}
          </div>
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.92rem' }}>
          <thead><tr><th style={cell}>{t('item')}</th><th style={cell}>{t('qty')}</th><th style={cell}>{t('unit')}</th><th style={cell}>{t('amount')}</th></tr></thead>
          <tbody>
            <tr>
              <td style={cell}>{t('seatLine', { months, from: day(inv.period_start), to: day(inv.period_end) })}</td>
              <td style={cell}>{inv.seats}</td>
              <td style={cell}>{birr(inv.unit_price_cents)}</td>
              <td style={cell}>{birr(inv.subtotal_cents)}</td>
            </tr>
            <tr><td style={cell} colSpan={3}>{t('vatLine', { rate: inv.vat_rate_bp / 100 })}</td><td style={cell}>{birr(inv.vat_cents)}</td></tr>
            <tr><td style={{ ...cell, fontWeight: 800 }} colSpan={3}>{t('total')} ({inv.currency})</td><td style={{ ...cell, fontWeight: 800 }}>{birr(inv.total_cents)}</td></tr>
          </tbody>
        </table>
      </div>
    </PageTemplate>
  );
}
