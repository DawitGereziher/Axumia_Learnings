/** Settings with their defaults; read through PrivacySettings. See docs/phases/PHASE_7.md. */
export const PRIVACY_DEFAULTS = {
  /** Below this age a guardian must approve the account (Ethiopia 1321/2024: under 16) */
  PRIVACY_CONSENT_AGE: 16,
  /** Below this age no account can be made by the learner (COPPA: under 13) */
  PRIVACY_MIN_AGE: 13,
  PRIVACY_DELETION_GRACE_DAYS: 14,
  PRIVACY_GUARDIAN_LINK_DAYS: 14,
  /** An unanswered guardian request closes the account after this many days */
  PRIVACY_GUARDIAN_WAIT_DAYS: 30,
  PRIVACY_EXPORTS_PER_DAY: 3,
  RETENTION_ACCESS_LOG_DAYS: 180,
  RETENTION_RATE_LIMIT_DAYS: 7,
  RETENTION_SESSION_DAYS: 30,
  RETENTION_KYC_REJECTED_DAYS: 90,
  RETENTION_KYC_AFTER_PAYOUT_DAYS: 5 * 365,
  RETENTION_FINANCE_DAYS: 5 * 365,
} as const;

export type PrivacySettingName = keyof typeof PRIVACY_DEFAULTS;

/** Version of the legal texts in force when no setting names one (ISO date of publication). */
export const DEFAULT_LEGAL_VERSION = '2026-12-15';

export const AGE_STATUS = {
  UNKNOWN: 'unknown',
  ADULT: 'adult',
  MINOR_PENDING: 'minor_pending',
  MINOR_CONSENTED: 'minor_consented',
  MINOR_REFUSED: 'minor_refused',
} as const;
export type AgeStatus = (typeof AGE_STATUS)[keyof typeof AGE_STATUS];

export const CONSENT_PURPOSE = {
  TERMS: 'terms',
  PRIVACY: 'privacy',
  MARKETING_EMAIL: 'marketing_email',
  GUARDIAN: 'guardian',
} as const;
export type ConsentPurpose =
  (typeof CONSENT_PURPOSE)[keyof typeof CONSENT_PURPOSE];

export const REQUEST_KIND = {
  EXPORT: 'export',
  DELETION: 'deletion',
  PAYOUT_DESTINATION: 'payout_destination',
} as const;
export type RequestKind = (typeof REQUEST_KIND)[keyof typeof REQUEST_KIND];

export const PRIVACY_JOBS = {
  DAILY: 'privacy_daily',
  ERASE_DUE: 'privacy_erase_due',
} as const;

/** Codes the web and mobile apps switch on */
export const PRIVACY_ERRORS = {
  ONBOARDING_REQUIRED: 'PRIVACY_ONBOARDING_REQUIRED',
  GUARDIAN_CONSENT_REQUIRED: 'GUARDIAN_CONSENT_REQUIRED',
  TOO_YOUNG: 'TOO_YOUNG',
  DELETION_BLOCKED: 'DELETION_BLOCKED',
  CODE_INVALID: 'CODE_INVALID',
  RATE_LIMITED: 'RATE_LIMITED',
} as const;
