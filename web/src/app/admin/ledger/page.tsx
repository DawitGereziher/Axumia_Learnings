'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Download } from 'lucide-react';
import { authFetch } from '@/lib/auth';
import { downloadText } from '@/lib/http';
import { API, api, apiError, errMsg, useAdmin, Pager, PAGE_SIZE, type TransactionRow } from '@/components/admin/shared';

/** Every payment: search by reference or buyer, and export the ledger as CSV. */
export default function AdminLedgerPage() {
  const tr = useTranslations('pages.admin');
  const { showToast } = useAdmin();
  const [transactions, setTransactions] = useState<TransactionRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [txSearch, setTxSearch] = useState('');

  const loadTransactions = useCallback(async () => {
    const qs = new URLSearchParams({ limit: String(PAGE_SIZE), page: String(page) });
    if (txSearch) qs.set('search', txSearch);
    try {
      const d = await api.get(`/transactions?${qs}`);
      setTransactions(d.data || []);
      setTotal(Number(d.total ?? 0));
    } catch (e) { showToast(errMsg(e), false); }
  }, [txSearch, page, showToast]);

  useEffect(() => {
    const t = setTimeout(() => { void loadTransactions(); }, 300);
    return () => clearTimeout(t);
  }, [loadTransactions]);

  const handleExportCsv = async () => {
    try {
      const r = await authFetch(`${API}/api/admin/transactions/export-csv`);
      if (!r.ok) throw await apiError(r);
      const csv = await r.text();
      downloadText(csv, `axumia_transactions_${new Date().toISOString().slice(0, 10)}.csv`);
      showToast(tr('exportedCsvFile'));
    } catch (e) { showToast(errMsg(e), false); }
  };

  return (
    <>
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '1rem' }}>
          <input aria-label={tr('searchTxrefOrEmail')}
            type="search"
            placeholder={tr('searchTxrefOrEmail')}
            value={txSearch}
            onChange={(e) => { setTxSearch(e.target.value); setPage(1); }}
            style={{ minWidth: 260, padding: '0.75rem 1rem', background: 'var(--overlay-1)', border: '1px solid var(--card-border)', borderRadius: 10, color: 'var(--text-primary)', outline: 'none' }}
          />
          <button
            onClick={handleExportCsv}
            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.75rem 1.25rem', borderRadius: 10, background: '#818cf8', border: 'none', color: '#fff', fontWeight: 700, cursor: 'pointer' }}
          >
            <Download size={16} />{' '}{tr('exportCsvLedger')}
          </button>
        </div>

        <div style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, overflow: 'hidden' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1.2fr 120px 120px 100px', padding: '0.85rem 1.25rem', borderBottom: '1px solid var(--card-border)', fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
            <span>{tr('txReference')}</span>
            <span>{tr('payer')}</span>
            <span>{tr('amount')}</span>
            <span>{tr('commission')}</span>
            <span>{tr('status')}</span>
          </div>
          {transactions.map((t) => (
            <div key={t.id} style={{ display: 'grid', gridTemplateColumns: '1.5fr 1.2fr 120px 120px 100px', padding: '0.9rem 1.25rem', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
              <div style={{ fontWeight: 700, fontSize: '0.85rem', color: 'var(--text-primary)', fontFamily: 'monospace' }}>{t.provider_tx_ref || t.id.slice(0, 13)}</div>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>{t.user?.email || tr('guest')}</div>
              <div style={{ fontWeight: 700, color: 'var(--success)' }}>{tr('etb4', { tAmount: Number(t.amount) })}</div>
              <div style={{ fontSize: '0.82rem', color: 'var(--gold)' }}>{tr('etb5', { platformFee: Number(t.platform_fee) })}</div>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: t.status === 'paid' ? '#34d399' : '#f59e0b', textTransform: 'uppercase' }}>{t.status}</div>
            </div>
          ))}
        </div>
      </div>
      <Pager page={page} total={total} pageSize={PAGE_SIZE} onPage={setPage} />
    </>
  );
}
