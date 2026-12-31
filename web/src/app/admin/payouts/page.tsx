'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Eye } from 'lucide-react';
import { api, errMsg, useAdmin, NoteDialog, PAYOUT_NEXT, type Payout, type PayoutDecision } from '@/components/admin/shared';

/** Instructor payout requests: show the destination (audited) and record each decision. */
export default function AdminPayoutsPage() {
  const tr = useTranslations('pages.admin');
  const { showToast, refreshCounts } = useAdmin();
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [payoutDialog, setPayoutDialog] = useState<{ payout: Payout; action: PayoutDecision } | null>(null);
  const [payoutBusy, setPayoutBusy] = useState(false);
  const [destinations, setDestinations] = useState<Record<string, string>>({});
  const [destinationBusy, setDestinationBusy] = useState<string | null>(null);

  const loadPayouts = useCallback(async () => {
    try { setPayouts(await api.get('/payouts/all')); } catch (e) { showToast(errMsg(e), false); }
  }, [showToast]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads this page's data from the API
  useEffect(() => { void loadPayouts(); }, [loadPayouts]);

  const handlePayoutAction = async (note: string) => {
    if (!payoutDialog) return;
    setPayoutBusy(true);
    try {
      await api.post(`/finance/payouts/${payoutDialog.payout.id}/decision`, { decision: payoutDialog.action, notes: note || undefined });
      showToast(tr('payoutMarkedAs', { payoutDialogAction: tr(`payoutDecision.${payoutDialog.action}`) }));
      setPayoutDialog(null);
      loadPayouts();
      refreshCounts();
    } catch (e) { showToast(errMsg(e), false); }
    finally { setPayoutBusy(false); }
  };

  const revealDestination = async (payoutId: string) => {
    if (destinations[payoutId]) {
      setDestinations(({ [payoutId]: _hidden, ...rest }) => rest);
      return;
    }
    setDestinationBusy(payoutId);
    try {
      const d = await api.get(`/finance/payouts/${payoutId}/destination`);
      setDestinations((prev) => ({ ...prev, [payoutId]: String(d?.destination ?? '—') }));
    } catch (e) {
      showToast(errMsg(e), false);
    } finally {
      setDestinationBusy(null);
    }
  };

  return (
    <>
      {payoutDialog && (
        <NoteDialog
          title={tr('payoutDecisionTitle', { decision: tr(`payoutDecision.${payoutDialog.action}`) })}
          actionLabel={tr(`payoutDecision.${payoutDialog.action}`)}
          actionColor={payoutDialog.action === 'paid' ? '#10b981' : payoutDialog.action === 'processing' ? '#818cf8' : '#ef4444'}
          onConfirm={handlePayoutAction}
          onCancel={() => setPayoutDialog(null)}
          busy={payoutBusy}
        />
      )}

      <div>
        <h2 style={{ fontWeight: 800, fontSize: '1.25rem', marginBottom: '1rem' }}>{tr('instructorPayoutRequests')}</h2>
        {payouts.length === 0 ? (
          <div style={{ padding: '3rem', textAlign: 'center', background: 'var(--card-bg)', borderRadius: 16, border: '1px solid var(--card-border)', color: 'var(--text-muted)' }}>
            {tr('noPayoutRequestsRecorded')}
          </div>
        ) : (
          <div style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, overflow: 'hidden' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '120px 140px 1fr 120px 280px', padding: '0.85rem 1.25rem', borderBottom: '1px solid var(--card-border)', fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
              <span>{tr('amount')}</span>
              <span>{tr('method')}</span>
              <span>{tr('accountDetails')}</span>
              <span>{tr('status')}</span>
              <span>{tr('actions')}</span>
            </div>
            {payouts.map((p) => (
              <div key={p.id} style={{ display: 'grid', gridTemplateColumns: '120px 140px 1fr 120px 280px', padding: '1rem 1.25rem', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                <div style={{ fontWeight: 800, fontSize: '0.95rem', color: 'var(--gold)' }}>{tr('etb2', { pAmount: Number(p.amount) })}</div>
                <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', textTransform: 'capitalize' }}>{p.method.replace('_', ' ')}</div>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: '0.3rem', alignItems: 'flex-start' }}>
                  <span style={{ fontFamily: destinations[p.id] ? 'monospace' : undefined, color: destinations[p.id] ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                    {destinations[p.id] || p.destination_masked || p.account_details || '—'}
                  </span>
                  {(p.status === 'pending' || p.status === 'processing') && (
                    <button
                      type="button"
                      onClick={() => revealDestination(p.id)}
                      disabled={destinationBusy === p.id}
                      style={{ padding: '0.2rem 0.5rem', borderRadius: 6, background: 'rgba(129,140,248,0.12)', border: '1px solid rgba(129,140,248,0.35)', color: 'var(--info)', fontWeight: 700, fontSize: '0.7rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
                    >
                      <Eye size={11} /> {destinations[p.id] ? tr('hideDestination') : tr('showDestination')}
                    </button>
                  )}
                </div>
                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: p.status === 'paid' ? '#34d399' : p.status === 'pending' ? '#f59e0b' : p.status === 'processing' ? '#818cf8' : '#ef4444' }}>
                  {p.status.toUpperCase()}
                </div>
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                  {(PAYOUT_NEXT[p.status] ?? []).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setPayoutDialog({ payout: p, action: d })}
                      style={{
                        padding: '0.35rem 0.65rem', borderRadius: 6, fontWeight: 700, fontSize: '0.75rem', cursor: 'pointer',
                        ...(d === 'paid'
                          ? { background: '#10b981', border: 'none', color: '#fff' }
                          : d === 'processing'
                            ? { background: 'rgba(129,140,248,0.15)', border: '1px solid rgba(129,140,248,0.4)', color: 'var(--info)' }
                            : { background: 'rgba(239,68,68,0.2)', border: '1px solid rgba(239,68,68,0.4)', color: 'var(--error)' }),
                      }}
                    >
                      {tr(`payoutDecision.${d}`)}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
