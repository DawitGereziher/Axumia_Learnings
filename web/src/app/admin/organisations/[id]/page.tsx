'use client';

// Staff page for one organisation (phase G): school or company, single sign-on, and seat invoices.

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';
import { errMsg, panel, useAdmin } from '@/components/admin/shared';
import { birr } from '@/components/organisations/useOrgData';
import { orgJson, patch, post } from '@/lib/organisations';

interface Conn { issuer: string; client_id: string; email_domains: string[]; auto_join: boolean; status: string; redirect_uri: string }
interface Invoice { id: string; number: string | null; period_start: string; period_end: string; seats: number; total_cents: number; status: string }
interface Billing { invoices: Invoice[]; settings: { seat_price_cents: number | null; vat_rate_bp: number; seller: { tin: string | null } } }

const input: React.CSSProperties = { borderRadius: 8, border: '1px solid var(--card-border)', padding: '0.45rem 0.6rem', background: 'var(--bg-secondary)', color: 'var(--text-primary)', font: 'inherit' };
const small: React.CSSProperties = { fontSize: '0.8rem', padding: '0.35rem 0.8rem', borderRadius: 999 };

export default function AdminOrganisationPage() {
  const t = useTranslations('adminEnterprise');
  const { id } = useParams<{ id: string }>();
  const { showToast } = useAdmin();
  const [conn, setConn] = useState<Conn | null | undefined>(undefined);
  const [billing, setBilling] = useState<Billing | null>(null);
  const [form, setForm] = useState({ issuer: '', client_id: '', client_secret: '', domains: '', auto_join: true });
  const [period, setPeriod] = useState({ start: '', end: '' });

  const load = useCallback(() => {
    orgJson<Conn | null>(`/admin/${id}/sso`)
      .then((c) => {
        setConn(c);
        if (c) setForm((f) => ({ ...f, issuer: c.issuer, client_id: c.client_id, domains: c.email_domains.join(', '), auto_join: c.auto_join }));
      })
      .catch((e) => showToast(errMsg(e), false));
    orgJson<Billing>(`/${id}/billing`).then(setBilling).catch((e) => showToast(errMsg(e), false));
  }, [id, showToast]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); showToast(ok, true); load(); } catch (e) { showToast(errMsg(e), false); }
  };
  const put = (body: unknown): RequestInit => ({ method: 'PUT', body: JSON.stringify(body) });

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      <p style={{ margin: 0 }}><Link href="/admin/organisations">{t('back')}</Link></p>

      <section style={panel} aria-labelledby="ae-kind">
        <h2 id="ae-kind" style={{ margin: '0 0 0.5rem', fontSize: '1.05rem' }}>{t('kindTitle')}</h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn-ghost" style={small} onClick={() => run(() => orgJson(`/admin/${id}`, patch({ kind: 'school' })), t('saved'))}>{t('makeSchool')}</button>
          <button type="button" className="btn-ghost" style={small} onClick={() => run(() => orgJson(`/admin/${id}`, patch({ kind: 'company' })), t('saved'))}>{t('makeCompany')}</button>
        </div>
      </section>

      <section style={panel} aria-labelledby="ae-sso">
        <h2 id="ae-sso" style={{ margin: '0 0 0.25rem', fontSize: '1.05rem' }}>{t('ssoTitle')}</h2>
        <p style={{ margin: '0 0 0.75rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>{t('ssoIntro')}</p>
        {conn === undefined ? <Loader2 className="spin" size={18} aria-label={t('loading')} /> : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(() => orgJson(`/admin/${id}/sso`, put({
                issuer: form.issuer,
                client_id: form.client_id,
                ...(form.client_secret ? { client_secret: form.client_secret } : {}),
                email_domains: form.domains.split(/[\s,]+/).filter(Boolean),
                auto_join: form.auto_join,
              })), t('saved'));
              setForm((f) => ({ ...f, client_secret: '' }));
            }}
            style={{ display: 'grid', gap: '0.5rem', maxWidth: 560 }}
          >
            <label style={{ display: 'grid', gap: 4 }}>{t('issuer')}<input required value={form.issuer} onChange={(e) => setForm({ ...form, issuer: e.target.value })} style={input} placeholder="https://login.microsoftonline.com/…/v2.0" /></label>
            <label style={{ display: 'grid', gap: 4 }}>{t('clientId')}<input required value={form.client_id} onChange={(e) => setForm({ ...form, client_id: e.target.value })} style={input} /></label>
            <label style={{ display: 'grid', gap: 4 }}>{conn ? t('clientSecretKeep') : t('clientSecret')}<input type="password" autoComplete="off" required={!conn} value={form.client_secret} onChange={(e) => setForm({ ...form, client_secret: e.target.value })} style={input} /></label>
            <label style={{ display: 'grid', gap: 4 }}>{t('domains')}<input required value={form.domains} onChange={(e) => setForm({ ...form, domains: e.target.value })} style={input} placeholder="school.edu.et" /></label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={form.auto_join} onChange={(e) => setForm({ ...form, auto_join: e.target.checked })} />{t('autoJoin')}</label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="submit" className="btn-primary" style={small}>{t('save')}</button>
              {conn && (
                <button type="button" className="btn-ghost" style={small} onClick={() => run(() => orgJson(`/admin/${id}/sso/status`, post({ status: conn.status === 'active' ? 'disabled' : 'active' })), t('saved'))}>
                  {conn.status === 'active' ? t('turnOff') : t('turnOn')}
                </button>
              )}
            </div>
            {conn && <p style={{ margin: 0, fontSize: '0.85rem' }}>{t('redirect')}: <code>{conn.redirect_uri}</code> · {conn.status === 'active' ? t('on') : t('off')}</p>}
          </form>
        )}
      </section>

      <section style={panel} aria-labelledby="ae-inv">
        <h2 id="ae-inv" style={{ margin: '0 0 0.25rem', fontSize: '1.05rem' }}>{t('invoicesTitle')}</h2>
        {billing && billing.settings.seat_price_cents === null && <p style={{ margin: '0 0 0.5rem', color: 'var(--warning)' }}>{t('noPrice')}</p>}
        {billing && !billing.settings.seller.tin && <p style={{ margin: '0 0 0.5rem', color: 'var(--warning)' }}>{t('noTin')}</p>}
        <form
          onSubmit={(e) => { e.preventDefault(); run(() => orgJson(`/admin/${id}/invoices`, post({ period_start: period.start, period_end: period.end })), t('draftMade')); }}
          style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end', marginBottom: '0.75rem' }}
        >
          <label style={{ display: 'grid', gap: 4 }}>{t('from')}<input type="date" required value={period.start} onChange={(e) => setPeriod({ ...period, start: e.target.value })} style={input} /></label>
          <label style={{ display: 'grid', gap: 4 }}>{t('to')}<input type="date" required value={period.end} onChange={(e) => setPeriod({ ...period, end: e.target.value })} style={input} /></label>
          <button type="submit" className="btn-primary" style={small}>{t('makeDraft')}</button>
        </form>
        {!billing ? null : billing.invoices.length === 0 ? <p style={{ margin: 0 }}>{t('noInvoices')}</p> : (
          <ul style={{ margin: 0, paddingInlineStart: '1.1rem', display: 'grid', gap: 6 }}>
            {billing.invoices.map((i) => (
              <li key={i.id}>
                <Link href={`/organisations/${id}/billing/${i.id}`}>{i.number ?? t('draft')}</Link>{' '}
                · {i.period_start.slice(0, 10)} → {i.period_end.slice(0, 10)} · {t('seats', { count: i.seats })} · {birr(i.total_cents)} ETB · {t(`status.${i.status}`)}{' '}
                {i.status === 'draft' && <button type="button" className="btn-ghost" style={small} onClick={() => run(() => orgJson(`/admin/${id}/invoices/${i.id}/issue`, post({})), t('issued'))}>{t('issue')}</button>}
                {i.status === 'issued' && <button type="button" className="btn-ghost" style={small} onClick={() => { const ref = prompt(t('paidPrompt')); if (ref) run(() => orgJson(`/admin/${id}/invoices/${i.id}/paid`, post({ payment_ref: ref })), t('saved')); }}>{t('markPaid')}</button>}
                {(i.status === 'draft' || i.status === 'issued') && <button type="button" className="btn-ghost" style={small} onClick={() => { const reason = prompt(t('voidPrompt')); if (reason) run(() => orgJson(`/admin/${id}/invoices/${i.id}/void`, post({ reason })), t('saved')); }}>{i.status === 'draft' ? t('deleteDraft') : t('void')}</button>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
