'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { paymentsApi, type Receipt } from '@/lib/api';

function money(value: string, currency: string) {
  const n = Number(value);
  return `${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
}

/** A printable receipt or credit note. Only its buyer can open it. */
export default function ReceiptPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? '';
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!id) return;
    paymentsApi
      .getReceipt(id)
      .then(setReceipt)
      .catch((err: Error) => setError(err.message || 'Receipt not found'));
  }, [id]);

  const isCredit = receipt?.kind === 'credit_note';

  return (
    <>
      <Navbar />
      <main style={{ maxWidth: 760, margin: '0 auto', padding: '6rem 1.25rem 3rem' }}>
        {error && (
          <p role="alert" style={{ color: '#dc2626' }}>
            {error}
          </p>
        )}
        {!receipt && !error && <p>Loading…</p>}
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
                  {isCredit ? 'Credit note' : 'Receipt'}
                </h1>
                <p style={{ margin: '0.25rem 0 0', fontFamily: 'monospace' }}>{receipt.number}</p>
                <p style={{ margin: '0.25rem 0 0', color: 'var(--text-secondary)' }}>
                  Issued {new Date(receipt.issued_at).toLocaleString()}
                </p>
              </div>
              <div style={{ textAlign: 'right' }}>
                <strong>{receipt.seller.legal_name}</strong>
                {receipt.seller.address && <div>{receipt.seller.address}</div>}
                {receipt.seller.tin && <div>TIN: {receipt.seller.tin}</div>}
              </div>
            </header>

            <section style={{ marginTop: '1.5rem' }}>
              <h2 style={{ fontSize: '1rem', margin: '0 0 0.25rem' }}>Billed to</h2>
              <div>{receipt.buyer.name}</div>
              <div style={{ color: 'var(--text-secondary)' }}>{receipt.buyer.email}</div>
            </section>

            <table style={{ width: '100%', marginTop: '1.5rem', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--card-border)' }}>
                  <th scope="col" style={{ padding: '0.5rem 0' }}>Item</th>
                  <th scope="col" style={{ padding: '0.5rem 0', textAlign: 'right' }}>Price</th>
                  <th scope="col" style={{ padding: '0.5rem 0', textAlign: 'right' }}>Discount</th>
                  <th scope="col" style={{ padding: '0.5rem 0', textAlign: 'right' }}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {receipt.lines.map((line, i) => (
                  <tr key={i} style={{ borderBottom: '1px solid var(--card-border)' }}>
                    <td style={{ padding: '0.5rem 0' }}>
                      {line.description}
                      {line.reason && (
                        <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Reason: {line.reason}</div>
                      )}
                    </td>
                    <td style={{ textAlign: 'right' }}>{money(line.unit_price, receipt.currency)}</td>
                    <td style={{ textAlign: 'right' }}>{money(line.discount, receipt.currency)}</td>
                    <td style={{ textAlign: 'right' }}>{money(line.amount, receipt.currency)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                {receipt.seller.vat_rate_percent > 0 && (
                  <tr>
                    <td colSpan={3} style={{ padding: '0.5rem 0', textAlign: 'right' }}>
                      Includes VAT ({receipt.seller.vat_rate_percent}%)
                    </td>
                    <td style={{ textAlign: 'right' }}>{money(receipt.tax_total, receipt.currency)}</td>
                  </tr>
                )}
                <tr>
                  <th scope="row" colSpan={3} style={{ padding: '0.5rem 0', textAlign: 'right' }}>
                    {isCredit ? 'Total refunded' : 'Total paid'}
                  </th>
                  <td style={{ textAlign: 'right', fontWeight: 700 }}>{money(receipt.total, receipt.currency)}</td>
                </tr>
              </tfoot>
            </table>

            <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.75rem' }} className="no-print">
              <button type="button" className="btn-primary" onClick={() => window.print()}>
                Print or save as PDF
              </button>
              <Link href="/dashboard" style={{ alignSelf: 'center' }}>
                Back to dashboard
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
