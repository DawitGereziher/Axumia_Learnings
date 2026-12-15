/** Ledger account codes. Instructor accounts carry the instructor profile id as a suffix. */
export const ACCOUNT = {
  GATEWAY: 'ASSET:GATEWAY',
  COMMISSION: 'REVENUE:COMMISSION',
  WITHHOLDING_TAX: 'LIABILITY:WITHHOLDING_TAX',
  instructorHeld: (instructorId: string) =>
    `LIABILITY:INSTRUCTOR_HELD:${instructorId}`,
  instructorAvailable: (instructorId: string) =>
    `LIABILITY:INSTRUCTOR_AVAILABLE:${instructorId}`,
  payoutInFlight: (instructorId: string) =>
    `LIABILITY:PAYOUT_IN_FLIGHT:${instructorId}`,
} as const;

export type AccountType = 'asset' | 'liability' | 'revenue' | 'expense';

export enum EntryKind {
  SALE = 'sale',
  RELEASE = 'release',
  REFUND = 'refund',
  PAYOUT_REQUEST = 'payout_request',
  PAYOUT_PAID = 'payout_paid',
  PAYOUT_REVERSAL = 'payout_reversal',
  ADJUSTMENT = 'adjustment',
}

export const DEFAULT_CURRENCY = 'ETB';

/** Jobs on the `payouts` queue, all handled by FinanceProcessor. */
export const FINANCE_JOBS = {
  CLEANUP_ABANDONED: 'cleanup_abandoned_transactions',
  RELEASE_EARNINGS: 'release_earnings',
  AUTO_CONFIRM_HELP_SESSIONS: 'auto_confirm_help_sessions',
  RECONCILE: 'reconcile_payments',
} as const;

/** Settings with their defaults; read through FinanceSettings. */
export const FINANCE_DEFAULTS = {
  FINANCE_COURSE_HOLD_DAYS: 7,
  FINANCE_BOOKING_HOLD_HOURS: 24,
  FINANCE_SHORT_SESSION_HOLD_HOURS: 48,
  HELP_SESSION_AUTO_CONFIRM_HOURS: 24,
  PAYOUT_MIN_AMOUNT: 100,
  PAYOUT_WITHHOLDING_PERCENT: 0,
  RECONCILIATION_WINDOW_DAYS: 2,
  RECONCILIATION_MAX_GATEWAY_CALLS: 500,
  CHECKOUT_EXPIRY_MINUTES: 30,
} as const;

export type FinanceSettingName = keyof typeof FINANCE_DEFAULTS;
