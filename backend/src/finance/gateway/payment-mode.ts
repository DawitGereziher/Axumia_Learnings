import { isPlaceholder } from '../../config/env.validation';

export type PaymentMode = 'live' | 'mock';

type EnvLike = Record<string, string | undefined>;

/**
 * Decides whether checkouts go to Chapa ('live') or are fulfilled locally without
 * payment ('mock', for development and automated tests only).
 *
 * Fail-secure rule: production is always 'live'. A missing or placeholder key in
 * production is a configuration error (rejected at boot by env validation), never a
 * reason to hand out paid content for free.
 */
export function resolvePaymentMode(env: EnvLike): PaymentMode {
  if (env.NODE_ENV === 'production') return 'live';
  if (env.PAYMENTS_MOCK_MODE === 'true') return 'mock';

  const key = env.CHAPA_SECRET_KEY ?? '';
  if (key.trim() === '' || isPlaceholder(key)) return 'mock';
  return 'live';
}

/**
 * Defence in depth for code paths that fulfil an order without payment. Throws if it is
 * ever reached in production, whatever the mode resolver said.
 */
export function assertMockPaymentsAllowed(env: EnvLike): void {
  if (env.NODE_ENV === 'production') {
    throw new Error('Mock payment fulfilment is not allowed in production');
  }
}
