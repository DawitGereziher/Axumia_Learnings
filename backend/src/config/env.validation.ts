/**
 * Environment validation — runs once at boot through ConfigModule.forRoot({ validate }).
 *
 * Principle: fail secure. In production the process refuses to start when a secret the
 * running code depends on is missing, too short, or still a placeholder, instead of
 * silently falling back to a development value.
 *
 * Kept as a pure function so it can be unit-tested without starting Nest.
 */

import { createPrivateKey } from 'crypto';

export type RawEnv = Record<string, string | undefined>;

/** Substrings that mark a value as a placeholder copied from an example file. */
const PLACEHOLDER_MARKERS = [
  'change-me',
  'change-in-production',
  'changeme',
  'your-',
  'your_',
  'placeholder',
  'replace_me',
  'replace-me',
  'example',
  'mock',
  'dummy',
  'for-development',
];

interface SecretRule {
  key: string;
  minLength: number;
  /** Extra check, returns an error message or null. */
  check?: (value: string) => string | null;
}

/** Secrets that must be real in production. */
const PRODUCTION_SECRETS: SecretRule[] = [
  { key: 'JWT_SECRET', minLength: 32 },
  {
    key: 'CHAPA_SECRET_KEY',
    minLength: 16,
    check: (v) =>
      /_TEST-/i.test(v)
        ? 'is a Chapa test key; production needs a live key'
        : null,
  },
  { key: 'CHAPA_WEBHOOK_SECRET', minLength: 16 },
  { key: 'CONTENT_SIGNATURE_SECRET', minLength: 32 },
  { key: 'YOUTUBE_ENCRYPTION_SECRET', minLength: 32 },
  { key: 'YOUTUBE_ENCRYPTION_SALT', minLength: 16 },
  {
    key: 'ENCRYPTION_KEY',
    minLength: 64,
    check: (v) =>
      /^[0-9a-fA-F]{64}$/.test(v)
        ? null
        : 'must be exactly 64 hex characters (32 bytes)',
  },
];

/** Plain settings that must be present in production. */
const PRODUCTION_REQUIRED = [
  'REDIS_HOST',
  'FRONTEND_URL',
  'API_PUBLIC_URL',
  // How many proxies sit in front of the API (0 when none). Without it, rate limits and audit
  // records see the proxy's address instead of the visitor's.
  'TRUST_PROXY',
];

/** Switches that open test-only shortcuts and must never be on in production. */
const FORBIDDEN_IN_PRODUCTION: Array<{
  key: string;
  when: (v: string) => boolean;
  reason: string;
}> = [
  {
    key: 'INTERNAL_TEST_KEY',
    when: (v) => v.length > 0,
    reason: 'enables the rate-limit bypass for test runs',
  },
  {
    key: 'PAYMENTS_MOCK_MODE',
    when: (v) => v === 'true',
    reason: 'fulfils orders without payment',
  },
  {
    key: 'ALLOW_MOCK_AUTH',
    when: (v) => v === 'true',
    reason: 'signs users in with a fake OAuth profile',
  },
  {
    key: 'ADMIN_MFA_REQUIRED',
    when: (v) => v === 'false',
    reason: 'lets admins act without two-step verification',
  },
  {
    key: 'COOKIE_SECURE',
    when: (v) => v === 'false',
    reason: 'sends session cookies over plain HTTP',
  },
];

/**
 * CREDENTIAL_SIGNING_KEY signs certificates (phase 4). It must be an RSA private key of at least
 * 2048 bits in PEM form ("\n" escapes allowed). Returns an error message or null.
 */
export function credentialKeyError(raw: string): string | null {
  try {
    const key = createPrivateKey(raw.replace(/\\n/g, '\n'));
    if (key.asymmetricKeyType !== 'rsa') return 'must be an RSA private key';
    const bits = key.asymmetricKeyDetails?.modulusLength ?? 0;
    if (bits < 2048) return 'must be at least 2048 bits';
    return null;
  } catch {
    return 'is not a readable PEM private key';
  }
}

const TRUST_PROXY_NAMES = new Set(['loopback', 'linklocal', 'uniquelocal']);

/** Express "trust proxy": a hop count (0 to 10) or the names loopback, linklocal, uniquelocal. */
export function parseTrustProxy(
  raw: string | undefined,
): number | string | false {
  if (raw === undefined || raw === '') return false;
  if (/^\d+$/.test(raw)) return Number(raw);
  return raw;
}

function checkTrustProxy(env: RawEnv, errors: string[]) {
  const raw = env.TRUST_PROXY;
  if (raw === undefined || raw === '') return;
  if (/^\d+$/.test(raw)) {
    if (Number(raw) > 10)
      errors.push('TRUST_PROXY must be a hop count between 0 and 10');
    return;
  }
  const names = raw.split(',').map((x) => x.trim());
  if (!names.every((n) => TRUST_PROXY_NAMES.has(n))) {
    errors.push(
      'TRUST_PROXY must be a hop count (0 to 10) or loopback, linklocal, uniquelocal',
    );
  }
}

export function isPlaceholder(value: string): boolean {
  const lower = value.toLowerCase();
  return PLACEHOLDER_MARKERS.some((m) => lower.includes(m));
}

function checkInt(
  env: RawEnv,
  key: string,
  min: number,
  max: number,
  errors: string[],
) {
  const raw = env[key];
  if (raw === undefined || raw === '') return;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    errors.push(
      `${key} must be an integer between ${min} and ${max} (got "${raw}")`,
    );
  }
}

function checkUrl(
  env: RawEnv,
  key: string,
  errors: string[],
  requireHttps: boolean,
) {
  const raw = env[key];
  if (!raw) return;
  try {
    const url = new URL(raw);
    if (requireHttps && url.protocol !== 'https:') {
      errors.push(`${key} must use https in production`);
    }
  } catch {
    errors.push(`${key} must be a valid URL`);
  }
}

/**
 * Returns the list of problems. Empty list means the environment is acceptable.
 */
const LEGAL_VERSION = /^[A-Za-z0-9._-]{1,32}$/;

/** Privacy settings (phase 7); defaults in src/privacy/privacy.constants.ts. */
function checkPrivacy(env: RawEnv, errors: string[]) {
  checkInt(env, 'PRIVACY_MIN_AGE', 0, 21, errors);
  checkInt(env, 'PRIVACY_CONSENT_AGE', 0, 21, errors);
  const min = Number(env.PRIVACY_MIN_AGE ?? 13);
  const consent = Number(env.PRIVACY_CONSENT_AGE ?? 16);
  if (Number.isInteger(min) && Number.isInteger(consent) && min > consent) {
    errors.push('PRIVACY_MIN_AGE cannot be above PRIVACY_CONSENT_AGE');
  }
  checkInt(env, 'PRIVACY_DELETION_GRACE_DAYS', 0, 90, errors);
  checkInt(env, 'PRIVACY_GUARDIAN_LINK_DAYS', 1, 60, errors);
  checkInt(env, 'PRIVACY_GUARDIAN_WAIT_DAYS', 1, 365, errors);
  checkInt(env, 'PRIVACY_EXPORTS_PER_DAY', 1, 50, errors);
  checkInt(env, 'RETENTION_ACCESS_LOG_DAYS', 1, 3650, errors);
  checkInt(env, 'RETENTION_RATE_LIMIT_DAYS', 1, 365, errors);
  checkInt(env, 'RETENTION_SESSION_DAYS', 1, 365, errors);
  checkInt(env, 'RETENTION_KYC_REJECTED_DAYS', 1, 3650, errors);
  checkInt(env, 'RETENTION_KYC_AFTER_PAYOUT_DAYS', 365, 7300, errors);
  checkInt(env, 'RETENTION_FINANCE_DAYS', 365, 7300, errors);
  for (const key of ['LEGAL_TERMS_VERSION', 'LEGAL_PRIVACY_VERSION'] as const) {
    const value = env[key];
    if (value !== undefined && value !== '' && !LEGAL_VERSION.test(value)) {
      errors.push(`${key} must be a short version label such as 2026-12-15`);
    }
  }
  const gate = env.PRIVACY_PARTICIPATION_GATE;
  if (gate !== undefined && gate !== '' && !['on', 'off'].includes(gate)) {
    errors.push('PRIVACY_PARTICIPATION_GATE must be on or off');
  }
}

/** Logging, metrics and error tracking (docs/operations/OBSERVABILITY.md). */
function checkObservability(env: RawEnv, isProd: boolean, errors: string[]) {
  const level = env.LOG_LEVEL;
  if (level && !['verbose', 'debug', 'info', 'warn', 'error'].includes(level)) {
    errors.push('LOG_LEVEL must be one of verbose, debug, info, warn, error');
  }
  const format = env.LOG_FORMAT;
  if (format && !['json', 'pretty'].includes(format)) {
    errors.push('LOG_FORMAT must be json or pretty');
  }
  const token = env.METRICS_TOKEN;
  if (token !== undefined && token !== '') {
    if (token.length < 32) {
      errors.push('METRICS_TOKEN must be at least 32 characters when set');
    } else if (isProd && isPlaceholder(token)) {
      errors.push('METRICS_TOKEN is still a placeholder value');
    }
  }
  const dsn = env.SENTRY_DSN;
  if (dsn) {
    try {
      const url = new URL(dsn);
      if (!/^https?:$/.test(url.protocol) || !url.username) {
        errors.push('SENTRY_DSN must look like https://<key>@<host>/<project>');
      } else if (isProd && url.protocol !== 'https:') {
        errors.push('SENTRY_DSN must use https in production');
      }
    } catch {
      errors.push('SENTRY_DSN must look like https://<key>@<host>/<project>');
    }
  }
}

export function collectEnvErrors(env: RawEnv): string[] {
  const errors: string[] = [];
  const isProd = env.NODE_ENV === 'production';

  // ── Always required ──────────────────────────────────────────────────────────
  if (!env.DATABASE_URL) errors.push('DATABASE_URL is required');

  // ── Shape checks (all environments) ──────────────────────────────────────────
  checkInt(env, 'PORT', 1, 65535, errors);
  checkInt(env, 'REDIS_PORT', 1, 65535, errors);
  checkInt(env, 'PLATFORM_COMMISSION_PERCENT', 0, 100, errors);
  checkUrl(env, 'FRONTEND_URL', errors, isProd);
  checkUrl(env, 'API_PUBLIC_URL', errors, isProd);
  checkTrustProxy(env, errors);
  checkInt(env, 'PASSWORD_MIN_LENGTH', 8, 64, errors);
  // Money settings (phase 3): a typo here would silently fall back to a default
  checkInt(env, 'SELLER_VAT_RATE_PERCENT', 0, 99, errors);
  checkInt(env, 'PAYOUT_WITHHOLDING_PERCENT', 0, 100, errors);
  checkInt(env, 'PAYOUT_MIN_AMOUNT', 0, 10_000_000, errors);
  checkInt(env, 'FINANCE_COURSE_HOLD_DAYS', 0, 90, errors);
  checkInt(env, 'FINANCE_BOOKING_HOLD_HOURS', 0, 720, errors);
  checkInt(env, 'FINANCE_SHORT_SESSION_HOLD_HOURS', 0, 720, errors);
  checkInt(env, 'HELP_SESSION_AUTO_CONFIRM_HOURS', 1, 720, errors);
  checkInt(env, 'RECONCILIATION_WINDOW_DAYS', 1, 30, errors);
  // Learning settings (phase 4)
  checkInt(env, 'QUIZ_SUBMIT_GRACE_SECONDS', 0, 600, errors);
  checkPrivacy(env, errors);
  checkObservability(env, isProd, errors);
  if (isProd) {
    // Copied example hosts would send emails, OAuth callbacks and LTI launches to the wrong site.
    for (const key of [
      'FRONTEND_URL',
      'API_PUBLIC_URL',
      'CONTENT_ORIGIN',
    ] as const) {
      const value = env[key];
      if (!value) continue;
      try {
        const host = new URL(value).hostname;
        if (
          /(^|\.)example\.(com|org|net)$/.test(host) ||
          /\.(local|test|invalid|localhost)$/.test(host) ||
          host === 'localhost'
        ) {
          errors.push(`${key} still points at a sample host (${host})`);
        }
      } catch {
        /* URL errors are reported elsewhere */
      }
    }
  }
  if (env.APP_ROLE && !['all', 'api', 'worker'].includes(env.APP_ROLE)) {
    errors.push('APP_ROLE must be all, api or worker');
  }
  if (
    env.CREDENTIAL_ISSUER_NAME !== undefined &&
    env.CREDENTIAL_ISSUER_NAME.length > 120
  ) {
    errors.push('CREDENTIAL_ISSUER_NAME must be 120 characters or fewer');
  }
  if (env.CREDENTIAL_SIGNING_KEY) {
    const problem = credentialKeyError(env.CREDENTIAL_SIGNING_KEY);
    if (problem) errors.push(`CREDENTIAL_SIGNING_KEY ${problem}`);
  }
  // Interoperability (phase 5)
  if (env.LTI_TOOL_PRIVATE_KEY) {
    const problem = credentialKeyError(env.LTI_TOOL_PRIVATE_KEY);
    if (problem) errors.push(`LTI_TOOL_PRIVATE_KEY ${problem}`);
  }
  for (const key of ['XAPI_LRS_ENDPOINT', 'CONTENT_ORIGIN'] as const) {
    const value = env[key];
    if (!value) continue;
    let parsed: URL | null = null;
    try {
      parsed = new URL(value);
    } catch {
      /* reported below */
    }
    if (
      !parsed ||
      !/^https?:$/.test(parsed.protocol) ||
      parsed.username ||
      parsed.password
    ) {
      errors.push(`${key} must be an http(s) URL without credentials`);
    } else if (isProd && parsed.protocol !== 'https:') {
      errors.push(`${key} must use https in production`);
    }
  }
  if (
    env.XAPI_LRS_ENDPOINT &&
    (!env.XAPI_LRS_USERNAME || !env.XAPI_LRS_PASSWORD)
  ) {
    errors.push(
      'XAPI_LRS_USERNAME and XAPI_LRS_PASSWORD are required when XAPI_LRS_ENDPOINT is set',
    );
  }
  if (isProd && env.CONTENT_ORIGIN && env.FRONTEND_URL) {
    try {
      const content = new URL(env.CONTENT_ORIGIN);
      const front = new URL(env.FRONTEND_URL);
      const api = env.API_PUBLIC_URL ? new URL(env.API_PUBLIC_URL) : null;
      // Uploaded course packages run their own scripts, so they must not share a site with the app.
      if (
        content.hostname === front.hostname ||
        content.hostname === api?.hostname
      ) {
        errors.push(
          'CONTENT_ORIGIN must be its own host, separate from FRONTEND_URL and API_PUBLIC_URL',
        );
      }
    } catch {
      /* URL errors are reported elsewhere */
    }
  }
  if (
    env.API_CONTRACT_VERSION !== undefined &&
    !/^\d+\.\d+\.\d+$/.test(env.API_CONTRACT_VERSION)
  ) {
    errors.push('API_CONTRACT_VERSION must look like 1.2.3');
  }
  if (
    env.ENCRYPTION_KEY &&
    !/^[0-9a-fA-F]{64}$/.test(env.ENCRYPTION_KEY) &&
    !isProd
  ) {
    errors.push('ENCRYPTION_KEY must be exactly 64 hex characters (32 bytes)');
  }

  if (env.INTERNAL_TEST_KEY && env.INTERNAL_TEST_KEY.length < 32 && !isProd) {
    errors.push('INTERNAL_TEST_KEY must be at least 32 characters when set');
  }

  if (!isProd) {
    if (!env.JWT_SECRET) errors.push('JWT_SECRET is required');
    return errors;
  }

  // ── Production only ──────────────────────────────────────────────────────────
  for (const rule of PRODUCTION_SECRETS) {
    const value = env[rule.key];
    if (!value) {
      errors.push(`${rule.key} is required in production`);
      continue;
    }
    if (value.length < rule.minLength) {
      errors.push(`${rule.key} must be at least ${rule.minLength} characters`);
    }
    if (isPlaceholder(value)) {
      errors.push(`${rule.key} looks like a placeholder value`);
    }
    const extra = rule.check?.(value);
    if (extra) errors.push(`${rule.key} ${extra}`);
  }

  // Not in PRODUCTION_SECRETS: random base64 can contain a placeholder marker by chance
  if (!env.CREDENTIAL_SIGNING_KEY) {
    errors.push('CREDENTIAL_SIGNING_KEY is required in production');
  }

  for (const key of PRODUCTION_REQUIRED) {
    if (!env[key]) errors.push(`${key} is required in production`);
  }

  if (env.OUTBOUND_ALLOW_PRIVATE === 'true') {
    errors.push(
      'OUTBOUND_ALLOW_PRIVATE must not be true in production (it lets the server call private networks)',
    );
  }

  for (const rule of FORBIDDEN_IN_PRODUCTION) {
    const value = env[rule.key];
    if (value !== undefined && rule.when(value)) {
      errors.push(
        `${rule.key} must not be set in production (it ${rule.reason})`,
      );
    }
  }

  return errors;
}

/**
 * ConfigModule validate hook. Throws one error listing every problem, so an operator
 * can fix them all in a single pass. Secret values are never included in the message.
 */
export function validateEnv(env: RawEnv): RawEnv {
  const errors = collectEnvErrors(env);
  if (errors.length > 0) {
    throw new Error(
      `Invalid environment configuration (${errors.length} problem${errors.length > 1 ? 's' : ''}):\n  - ${errors.join('\n  - ')}`,
    );
  }
  return env;
}
