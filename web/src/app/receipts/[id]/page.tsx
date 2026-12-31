'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { paymentsApi, type Receipt } from '@/lib/api';
import { useTranslations, useFormatter } from 'next-intl';

/** An amount in the receipt's currency, written the reader's way (ETB 1,250.00, 1 250,00 ETB …). */
function money(format: ReturnType<typeof useFormatter>, value: string, currency: string) {
  return format.number(Number(value), { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** A printable receipt or credit note. Only its buyer can open it. */
export default function ReceiptPage() {
  const format = useFormatter();
  const t = useTranslations('pages.receiptsId');
  const params = useParams<{ id: string }>();
  const id = params?.id ?? '';
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!id) return;
    paymentsApi
      .getReceipt(id)
      .then(setReceipt)
      .catch((err: Error) => setError(err.message || t('receiptNotFound')));
  }, [id]);

  const isCredit = receipt?.kind === 'credit_note';

  return (
    <>
      <Navbar />
      <main style={{ maxWidth: 760, margin: '0 auto', padding: '6rem 1.25rem 3rem' }}>
        {error && (
          <p role="alert" style={{ color: 'var(--error)' }}>
            {error}
          </p>
        )}
        {!receipt && !error && <p>{t('loading')}</p>}
        {receipt && (
          <article
            aria-labelledby="receipt-title"
            style={{
              background: 'var(--card-bg, #fff)',
              color: 'var(--text-primary)',
              border: '1px solid var(--card-border)',
              borderRadius: 16,
              padding: '2rem',
            }}
          >
            <header style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
              <div>
                <h1 id="receipt-title" style={{ fontSize: '1.5rem', margin: 0 }}>
                  {isCredit ? t('creditNote') : t('receipt')}
                </h1>
                <p style={{ margin: '0.25rem 0 0', fontFamily: 'monospace' }}>{receipt.number}</p>
                <p style={{ margin: '0.25rem 0 0', color: 'var(--text-secondary)' }}>
                  {t('issued', { issuedAt: format.dateTime(new Date(receipt.issued_at), { dateStyle: 'medium', timeStyle: 'short' }) })}
                </p>
              </div>
              <div style={{ textAlign: 'end' }}>
                <strong>{receipt.seller.legal_name}</strong>
                {receipt.seller.address && <div>{receipt.seller.address}</div>}
                {receipt.seller.tin && <div>{t('tin', { sellerTin: receipt.seller.tin ?? '' })}</div>}
              </div>
            </header>

            <section style={{ marginTop: '1.5rem' }}>
              <h2 style={{ fontSize: '1rem', margin: '0 0 0.25rem' }}>{t('billedTo')}</h2>
              <div>{receipt.buyer.name}</div>
              <div style={{ color: 'var(--text-secondary)' }}>{receipt.buyer.email}</div>
            </section>

            <table style={{ width: '100%', marginTop: '1.5rem', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ textAlign: 'start', borderBottom: '1px solid var(--card-border)' }}>
                  <th scope="col" style={{ padding: '0.5rem 0' }}>{t('item')}</th>
                  <th scope="col" style={{ padding: '0.5rem 0', textAlign: 'end' }}>{t('price')}</th>
                  <th scope="col" style={{ padding: '0.5rem 0', textAlign: 'end' }}>{t('discount')}</th>
                  <th scope="col" style={{ padding: '0.5rem 0', textAlign: 'end' }}>{t('amount')}</th>
                </tr>
              </thead>
              <tbody>
                {receipt.lines.map((line, i) => (
                  <tr key={i} style={{ borderBottom: '1px solid var(--card-border)' }}>
                    <td style={{ padding: '0.5rem 0' }}>
                      {line.description}
                      {line.reason && (
                        <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>{t('reason', { lineReason: line.reason ?? '' })}</div>
                      )}
                    </td>
                    <td style={{ textAlign: 'end' }}>{money(format, line.unit_price, receipt.currency)}</td>
                    <td style={{ textAlign: 'end' }}>{money(format, line.discount, receipt.currency)}</td>
                    <td style={{ textAlign: 'end' }}>{money(format, line.amount, receipt.currency)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                {receipt.seller.vat_rate_percent > 0 && (
                  <tr>
                    <td colSpan={3} style={{ padding: '0.5rem 0', textAlign: 'end' }}>
                      {t('includesVat', { ratePercent: receipt.seller.vat_rate_percent ?? '' })}
                    </td>
                    <td style={{ textAlign: 'end' }}>{money(format, receipt.tax_total, receipt.currency)}</td>
                  </tr>
                )}
                <tr>
                  <th scope="row" colSpan={3} style={{ padding: '0.5rem 0', textAlign: 'end' }}>
                    {isCredit ? t('totalRefunded') : t('totalPaid')}
                  </th>
                  <td style={{ textAlign: 'end', fontWeight: 700 }}>{money(format, receipt.total, receipt.currency)}</td>
                </tr>
              </tfoot>
            </table>

            <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.75rem' }} className="no-print">
              <button type="button" className="btn-primary" onClick={() => window.print()}>
                {t('printOrSaveAs')}
              </button>
              <Link href="/dashboard" style={{ alignSelf: 'center' }}>
                {t('backToDashboard')}
              </Link>
            </div>
          </article>
        )}
      </main>
      <Footer />
      <style>{`@media print { nav, footer, .no-print { display: none !important; } main { padding-top: 0 !important; } }`}</style>
    </>
  );
}
