'use client';

// Earnings by month and by course, money waiting to be released, and a yearly statement
// download (platform checklist part 28). One series, so no legend; each bar has a tooltip
// and the same figures are in the table below it.

import React, { useEffect, useMemo, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Download } from 'lucide-react';
import Link from 'next/link';
import { authFetch } from '@/lib/auth';

interface Money { gross: number; refunded: number; fees: number; net: number }
interface Report {
  time_zone: string;
  totals: Money;
  months: (Money & { month: string })[];
  items: (Money & { key: string; kind: string; course_id: string | null; title: string | null })[];
  upcoming_releases: { date: string; amount: number }[];
}

const card: React.CSSProperties = {
  background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.25rem',
};

export default function EarningsReport() {
  const t = useTranslations('earningsReport');
  const format = useFormatter();
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);
  const [year, setYear] = useState(new Date().getFullYear());
  const [downloadError, setDownloadError] = useState('');
  const tz = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined;

  useEffect(() => {
    const q = tz ? `?tz=${encodeURIComponent(tz)}` : '';
    authFetch(`/api/payments/instructor/earnings/report${q}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then(setData)
      .catch(() => setError(true));
  }, [tz]);

  const etb = (n: number) => t('etb', { amount: format.number(n, { maximumFractionDigits: 2 }) });
  const monthLabel = (m: string, style: 'short' | 'long' = 'short') =>
    format.dateTime(new Date(`${m}-15T12:00:00Z`), { month: style, year: style === 'long' ? 'numeric' : '2-digit' });
  const max = useMemo(() => Math.max(1, ...(data?.months ?? []).map((m) => m.net)), [data]);

  const download = async () => {
    setDownloadError('');
    const q = new URLSearchParams({ year: String(year), ...(tz ? { tz } : {}) });
    const res = await authFetch(`/api/payments/instructor/earnings/statement.csv?${q}`);
    if (!res.ok) {
      setDownloadError(t('downloadFailed'));
      return;
    }
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `axumia-earnings-${year}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(a.href);
  };

  if (error) return <div style={card}><p style={{ margin: 0, color: 'var(--error)' }}>{t('loadFailed')}</p></div>;
  if (!data) return <div style={card} aria-busy="true"><p style={{ margin: 0, color: 'var(--text-muted)' }}>{t('loading')}</p></div>;

  const H = 160;
  const itemName = (i: Report['items'][number]) =>
    i.kind === 'course' ? i.title ?? t('courseRemoved') : i.kind === 'bookings' ? t('bookings') : i.kind === 'help' ? t('help') : t('other');
  const years = Array.from({ length: 4 }, (_, k) => new Date().getFullYear() - k);

  return (
    <section aria-labelledby="earnings-report-title" style={{ display: 'grid', gap: '1.25rem', marginBottom: '2rem' }}>
      <div style={card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: '0.5rem' }}>
          <h2 id="earnings-report-title" style={{ margin: 0, fontSize: '1.05rem' }}>{t('title')}</h2>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            {t('summary', { net: etb(data.totals.net), fees: etb(data.totals.fees), refunded: etb(data.totals.refunded) })}
          </span>
        </div>

        <div style={{ position: 'relative', marginTop: '1rem' }}>
          <div role="group" aria-label={t('chartLabel')} style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: H, borderBottom: '1px solid var(--card-border)' }}>
            {data.months.map((m, i) => {
              const h = m.net > 0 ? Math.max(3, Math.round((m.net / max) * (H - 8))) : 0;
              return (
                <div
                  key={m.month}
                  tabIndex={0}
                  role="img"
                  aria-label={t('barLabel', { month: monthLabel(m.month, 'long'), net: etb(m.net) })}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  style={{ flex: 1, height: '100%', display: 'flex', alignItems: 'flex-end', cursor: 'default', outlineOffset: 2 }}
                >
                  <div style={{ width: '100%', maxWidth: 28, margin: '0 auto', height: h, background: 'var(--accent)', borderRadius: '4px 4px 0 0', opacity: hover === null || hover === i ? 1 : 0.55 }} />
                </div>
              );
            })}
          </div>
          <div aria-hidden="true" style={{ display: 'flex', gap: 2, marginTop: 4 }}>
            {data.months.map((m, i) => (
              <span key={m.month} style={{ flex: 1, textAlign: 'center', fontSize: '0.65rem', color: 'var(--text-muted)', visibility: data.months.length > 8 && i % 2 ? 'hidden' : 'visible' }}>
                {monthLabel(m.month)}
              </span>
            ))}
          </div>
          {hover !== null && data.months[hover] && (
            <div role="tooltip" style={{ position: 'absolute', top: 0, insetInlineStart: `${((hover + 0.5) / data.months.length) * 100}%`, transform: 'translateX(-50%)', background: 'var(--dropdown-bg, var(--card-bg))', border: '1px solid var(--card-border)', borderRadius: 8, padding: '0.4rem 0.6rem', fontSize: '0.75rem', pointerEvents: 'none', whiteSpace: 'nowrap', zIndex: 2 }}>
              <strong>{monthLabel(data.months[hover].month, 'long')}</strong>
              <div>{t('net')}: {etb(data.months[hover].net)}</div>
              <div style={{ color: 'var(--text-muted)' }}>{t('gross')}: {etb(data.months[hover].gross)} · {t('fees')}: {etb(data.months[hover].fees)}</div>
              {data.months[hover].refunded > 0 && <div style={{ color: 'var(--text-muted)' }}>{t('refunded')}: {etb(data.months[hover].refunded)}</div>}
            </div>
          )}
        </div>

        <button type="button" className="btn-ghost" aria-expanded={showTable} onClick={() => setShowTable((v) => !v)} style={{ marginTop: '0.75rem', fontSize: '0.8rem', padding: '0.35rem 0.8rem', borderRadius: 999 }}>
          {showTable ? t('hideTable') : t('showTable')}
        </button>
        {showTable && (
          <div style={{ overflowX: 'auto', marginTop: '0.75rem' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
              <caption className="sr-only">{t('chartLabel')}</caption>
              <thead>
                <tr>{['month', 'gross', 'refunded', 'fees', 'net'].map((h) => <th key={h} scope="col" style={{ textAlign: h === 'month' ? 'start' : 'end', padding: '0.35rem', borderBottom: '1px solid var(--card-border)' }}>{t(h)}</th>)}</tr>
              </thead>
              <tbody>
                {data.months.map((m) => (
                  <tr key={m.month}>
                    <th scope="row" style={{ textAlign: 'start', padding: '0.35rem', fontWeight: 500 }}>{monthLabel(m.month, 'long')}</th>
                    {[m.gross, m.refunded, m.fees, m.net].map((v, k) => <td key={k} style={{ textAlign: 'end', padding: '0.35rem' }}>{etb(v)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1.25rem' }}>
        <div style={card}>
          <h3 style={{ margin: '0 0 0.75rem', fontSize: '0.95rem' }}>{t('byItem')}</h3>
          {data.items.length === 0 ? (
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.85rem' }}>{t('noSales')}</p>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
              <thead>
                <tr>
                  <th scope="col" style={{ textAlign: 'start', padding: '0.3rem', borderBottom: '1px solid var(--card-border)' }}>{t('item')}</th>
                  <th scope="col" style={{ textAlign: 'end', padding: '0.3rem', borderBottom: '1px solid var(--card-border)' }}>{t('gross')}</th>
                  <th scope="col" style={{ textAlign: 'end', padding: '0.3rem', borderBottom: '1px solid var(--card-border)' }}>{t('net')}</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((i) => (
                  <tr key={i.key}>
                    <th scope="row" style={{ textAlign: 'start', padding: '0.3rem', fontWeight: 500 }}>{i.course_id ? <Link href={`/instructor/analytics/${i.course_id}`}>{itemName(i)}</Link> : itemName(i)}</th>
                    <td style={{ textAlign: 'end', padding: '0.3rem' }}>{etb(i.gross)}</td>
                    <td style={{ textAlign: 'end', padding: '0.3rem' }}>{etb(i.net)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div style={card}>
          <h3 style={{ margin: '0 0 0.25rem', fontSize: '0.95rem' }}>{t('upcoming')}</h3>
          <p style={{ margin: '0 0 0.75rem', fontSize: '0.78rem', color: 'var(--text-muted)' }}>{t('upcomingHint')}</p>
          {data.upcoming_releases.length === 0 ? (
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.85rem' }}>{t('nothingHeld')}</p>
          ) : (
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.3rem', fontSize: '0.85rem' }}>
              {data.upcoming_releases.map((u) => (
                <li key={u.date} style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{format.dateTime(new Date(`${u.date}T12:00:00Z`), { dateStyle: 'medium' })}</span>
                  <strong>{etb(u.amount)}</strong>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div style={card}>
          <h3 style={{ margin: '0 0 0.25rem', fontSize: '0.95rem' }}>{t('statement')}</h3>
          <p style={{ margin: '0 0 0.75rem', fontSize: '0.78rem', color: 'var(--text-muted)' }}>{t('statementHint')}</p>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <label style={{ fontSize: '0.8rem' }}>
              <span className="sr-only">{t('year')}</span>
              <select value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label={t('year')} style={{ padding: '0.4rem 0.6rem', borderRadius: 8, background: 'var(--bg-secondary)', color: 'var(--text-primary)', border: '1px solid var(--card-border)' }}>
                {years.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
            <button type="button" className="btn-primary" onClick={download} style={{ padding: '0.45rem 0.9rem', fontSize: '0.82rem' }}>
              <Download size={14} aria-hidden="true" /> {t('download')}
            </button>
          </div>
          {downloadError && <p role="alert" style={{ color: 'var(--error)', fontSize: '0.8rem', margin: '0.5rem 0 0' }}>{downloadError}</p>}
        </div>
      </div>
    </section>
  );
}
