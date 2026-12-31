'use client';

// Billing details and seat invoices for an organisation's owners and admins (phase G).

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import { authFetch } from '@/lib/auth';
import { birr, useOrgData } from '@/components/organisations/useOrgData';

interface Invoice { id: string; number: string | null; period_start: string; period_end: string; total_cents: number; status: string; due_on: string | null }
interface Billing {
  profile: { legal_name: string; tin: string | null; vat_registered: boolean; address: string | null; billing_email: string | null } | null;
  invoices: Invoice[];
  settings: { seat_price_cents: number | null; vat_rate_bp: number };
}

const card: React.CSSProperties = { background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 12, padding: '1rem' };
const field: React.CSSProperties = { borderRadius: 8, border: '1px solid var(--card-border)', padding: '0.45rem 0.6rem', background: 'var(--bg-secondary)', color: 'var(--text-primary)', font: 'inherit' };
const cell: React.CSSProperties = { padding: '0.45rem 0.6rem', borderBottom: '1px solid var(--card-border)', textAlign: 'start' };

export default function OrgBillingPage() {
  const t = useTranslations('orgEnterprise');
  const f = useFormatter();
  const { id } = useParams<{ id: string }>();
  const { data, failed, loading, reload } = useOrgData<Billing>(`/api/organisations/${id}/billing`, `/organisations/${id}/billing`);
  const [form, setForm] = useState({ legal_name: '', tin: '', vat_registered: false, address: '', billing_email: '' });
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!data?.profile) return;
    const p = data.profile;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setForm({ legal_name: p.legal_name, tin: p.tin ?? '', vat_registered: p.vat_registered, address: p.address ?? '', billing_email: p.billing_email ?? '' });
  }, [data]);

  if (loading) return <PageTemplate><LoadingState /></PageTemplate>;
  if (failed === 'denied') return <PageTemplate><p style={{ maxWidth: 700, margin: '3rem auto', padding: '0 1rem' }}>{t('denied')}</p></PageTemplate>;
  if (failed || !data) return <PageTemplate><ErrorState /></PageTemplate>;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await authFetch(`/api/organisations/${id}/billing/profile`, {
      method: 'PUT',
      body: JSON.stringify({
        legal_name: form.legal_name,
        tin: form.tin || null,
        vat_registered: form.vat_registered,
        address: form.address || null,
        billing_email: form.billing_email || null,
      }),
    });
    setNote(r.ok ? t('profileSaved') : t('failed'));
    if (r.ok) reload();
  };

  return (
    <PageTemplate>
      <div style={{ maxWidth: 900, margin: '0 auto', padding: '2rem 1rem', display: 'grid', gap: '1rem' }}>
        <Link href={`/organisations/${id}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)', textDecoration: 'none' }}>
          <ArrowLeft aria-hidden="true" size={16} /> {t('back')}
        </Link>
        <h1 style={{ fontSize: '1.6rem', margin: 0 }}>{t('billingTitle')}</h1>
        <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
          {data.settings.seat_price_cents !== null
            ? t('priceLine', { price: birr(data.settings.seat_price_cents), vat: data.settings.vat_rate_bp / 100 })
            : t('priceUnset')}
        </p>
        <form onSubmit={save} style={{ ...card, display: 'grid', gap: '0.6rem' }} aria-labelledby="bill-profile">
          <h2 id="bill-profile" style={{ margin: 0, fontSize: '1.05rem' }}>{t('profileTitle')}</h2>
          <label style={{ display: 'grid', gap: 4 }}>{t('legalName')}<input required minLength={2} value={form.legal_name} onChange={(e) => setForm({ ...form, legal_name: e.target.value })} style={field} /></label>
          <label style={{ display: 'grid', gap: 4 }}>{t('tin')}<input inputMode="numeric" pattern="\d{10}" value={form.tin} onChange={(e) => setForm({ ...form, tin: e.target.value.trim() })} style={field} /></label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={form.vat_registered} onChange={(e) => setForm({ ...form, vat_registered: e.target.checked })} />{t('vatRegistered')}</label>
          <label style={{ display: 'grid', gap: 4 }}>{t('address')}<input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} style={field} /></label>
          <label style={{ display: 'grid', gap: 4 }}>{t('billingEmail')}<input type="email" value={form.billing_email} onChange={(e) => setForm({ ...form, billing_email: e.target.value })} style={field} /></label>
          <div><button type="submit" className="btn-primary">{t('save')}</button></div>
          {note && <p role="status" style={{ margin: 0 }}>{note}</p>}
        </form>
        <section style={card} aria-labelledby="bill-invoices">
          <h2 id="bill-invoices" style={{ margin: '0 0 0.5rem', fontSize: '1.05rem' }}>{t('invoicesTitle')}</h2>
          {data.invoices.length === 0 ? <p style={{ margin: 0 }}>{t('noInvoices')}</p> : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
                <thead><tr><th style={cell}>{t('number')}</th><th style={cell}>{t('period')}</th><th style={cell}>{t('total')}</th><th style={cell}>{t('statusCol')}</th></tr></thead>
                <tbody>
                  {data.invoices.map((i) => (
                    <tr key={i.id}>
                      <td style={cell}><Link href={`/organisations/${id}/billing/${i.id}`}>{i.number ?? t('draft')}</Link></td>
                      <td style={cell}>{f.dateTime(new Date(i.period_start), { dateStyle: 'medium', timeZone: 'UTC' })} – {f.dateTime(new Date(i.period_end), { dateStyle: 'medium', timeZone: 'UTC' })}</td>
                      <td style={cell}>{birr(i.total_cents)} ETB</td>
                      <td style={cell}>{t(`invoiceStatus.${i.status}`)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </PageTemplate>
  );
}
