import { toMinor } from '../money';

export interface ExpectedPayment {
  txRef: string;
  amount: unknown;
  currency: string;
}

export type VerificationOutcome =
  | {
      outcome: 'success';
      paidMinor: bigint;
      overpaidMinor: bigint;
      reference: string | null;
    }
  | { outcome: 'failed'; reason: string }
  | { outcome: 'pending'; reason: string }
  | { outcome: 'mismatch'; reason: string };

/**
 * Decide what Chapa's verify response means for one of our transactions. Pure, so it can be
 * tested without the network. A success only counts when the reference, currency and amount
 * all match what we asked for; paying less fails the transaction, paying more is accepted and
 * reported by reconciliation.
 */
export function interpretChapaVerification(
  response:
    | { status?: string; data?: Record<string, unknown> | null }
    | null
    | undefined,
  expected: ExpectedPayment,
): VerificationOutcome {
  const data = response?.data ?? null;
  const status =
    typeof data?.status === 'string' ? data.status.toLowerCase() : '';
  if (!data || !status)
    return { outcome: 'pending', reason: 'no status from gateway' };
  if (status === 'failed' || status === 'cancelled' || status === 'reversed') {
    return { outcome: 'failed', reason: `gateway status ${status}` };
  }
  if (status !== 'success')
    return { outcome: 'pending', reason: `gateway status ${status}` };

  if (typeof data.tx_ref === 'string' && data.tx_ref !== expected.txRef) {
    return { outcome: 'mismatch', reason: 'reference differs' };
  }
  const currency =
    typeof data.currency === 'string' ? data.currency.toUpperCase() : '';
  if (currency !== expected.currency.toUpperCase()) {
    return {
      outcome: 'mismatch',
      reason: `currency ${currency || 'missing'} instead of ${expected.currency}`,
    };
  }
  let paid: bigint;
  try {
    paid = toMinor(String(data.amount));
  } catch {
    return { outcome: 'mismatch', reason: 'amount missing' };
  }
  const due = toMinor(String(expected.amount));
  if (paid < due)
    return {
      outcome: 'mismatch',
      reason: `underpaid: ${paid} of ${due} minor units`,
    };
  const reference = typeof data.reference === 'string' ? data.reference : null;
  return {
    outcome: 'success',
    paidMinor: paid,
    overpaidMinor: paid - due,
    reference,
  };
}
