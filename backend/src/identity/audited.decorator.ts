import { SetMetadata } from '@nestjs/common';

export const AUDITED_KEY = 'identity:audited';

export interface AuditedOptions {
  /** What kind of thing the route acts on, e.g. "user", "course", "payout" */
  targetType?: string;
  /** Route parameter that holds the target's id */
  targetParam?: string;
  /** Body fields worth keeping in the record (never secrets) */
  bodyFields?: string[];
}

/**
 * Records every call of this route in the audit log, with its outcome, whether it succeeds or fails.
 * Use it on privileged and administrative actions (OWASP ASVS 16.2).
 */
export const Audited = (action: string, options: AuditedOptions = {}) =>
  SetMetadata(AUDITED_KEY, { action, ...options });
