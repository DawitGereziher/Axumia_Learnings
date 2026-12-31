import { generateKeyPairSync } from 'crypto';
import {
  collectEnvErrors,
  credentialKeyError,
  isPlaceholder,
  validateEnv,
  RawEnv,
} from './env.validation';

const strong = (n: number, ch = 'k') => ch.repeat(n);

const rsaPem = (bits: number) =>
  generateKeyPairSync('rsa', { modulusLength: bits }).privateKey.export({
    type: 'pkcs8',
    format: 'pem',
  }) as string;
const SIGNING_KEY = rsaPem(2048);

function validProductionEnv(): RawEnv {
  return {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://app:secret@db:5432/axumia',
    JWT_SECRET: strong(48, 'j'),
    CHAPA_SECRET_KEY: 'CHASECK-' + strong(32, 'c'),
    CHAPA_WEBHOOK_SECRET: strong(32, 'w'),
    CONTENT_SIGNATURE_SECRET: strong(40, 's'),
    YOUTUBE_ENCRYPTION_SECRET: strong(40, 'y'),
    YOUTUBE_ENCRYPTION_SALT: strong(20, 'z'),
    ENCRYPTION_KEY: 'a'.repeat(64),
    REDIS_HOST: 'redis',
    FRONTEND_URL: 'https://learn.axumia.com',
    API_PUBLIC_URL: 'https://api.axumia.com',
    TRUST_PROXY: '1',
    CREDENTIAL_SIGNING_KEY: SIGNING_KEY,
  };
}

describe('environment validation', () => {
  describe('production', () => {
    it('accepts a complete, strong configuration', () => {
      expect(collectEnvErrors(validProductionEnv())).toEqual([]);
    });

    it('rejects a missing Chapa key instead of falling back to mock payments', () => {
      const env = validProductionEnv();
      delete env.CHAPA_SECRET_KEY;
      expect(collectEnvErrors(env)).toContain(
        'CHAPA_SECRET_KEY is required in production',
      );
    });

    it('rejects a Chapa test key', () => {
      const env = {
        ...validProductionEnv(),
        CHAPA_SECRET_KEY: 'CHASECK_TEST-' + strong(30),
      };
      expect(collectEnvErrors(env).join('\n')).toMatch(
        /CHAPA_SECRET_KEY is a Chapa test key/,
      );
    });

    it('rejects placeholder values copied from example files', () => {
      const env = {
        ...validProductionEnv(),
        JWT_SECRET: 'your-secret-key-here-and-some-more-chars',
      };
      expect(collectEnvErrors(env)).toContain(
        'JWT_SECRET looks like a placeholder value',
      );
    });

    it('rejects a short JWT secret', () => {
      const env = { ...validProductionEnv(), JWT_SECRET: 'short' };
      expect(collectEnvErrors(env)).toContain(
        'JWT_SECRET must be at least 32 characters',
      );
    });

    it('rejects an encryption key that is not 32 bytes of hex', () => {
      const env = { ...validProductionEnv(), ENCRYPTION_KEY: 'z'.repeat(64) };
      expect(collectEnvErrors(env).join('\n')).toMatch(
        /ENCRYPTION_KEY must be exactly 64 hex/,
      );
    });

    it.each([
      ['INTERNAL_TEST_KEY', strong(40)],
      ['PAYMENTS_MOCK_MODE', 'true'],
      ['ALLOW_MOCK_AUTH', 'true'],
    ])('refuses the test-only switch %s', (key, value) => {
      const env = { ...validProductionEnv(), [key]: value };
      expect(collectEnvErrors(env).join('\n')).toMatch(
        new RegExp(`${key} must not be set in production`),
      );
    });

    it('requires https public URLs', () => {
      const env = {
        ...validProductionEnv(),
        FRONTEND_URL: 'http://learn.axumia.com',
      };
      expect(collectEnvErrors(env)).toContain(
        'FRONTEND_URL must use https in production',
      );
    });

    it('throws one error listing every problem without leaking values', () => {
      const env = {
        ...validProductionEnv(),
        JWT_SECRET: 'tiny-secret',
        CHAPA_WEBHOOK_SECRET: undefined,
      };
      expect(() => validateEnv(env)).toThrow(/2 problems/);
      try {
        validateEnv(env);
      } catch (e) {
        expect((e as Error).message).not.toContain('tiny-secret');
      }
    });
  });

  describe('development', () => {
    it('only needs a database URL and a JWT secret', () => {
      expect(
        collectEnvErrors({
          NODE_ENV: 'development',
          DATABASE_URL: 'postgresql://x',
          JWT_SECRET: 'dev',
        }),
      ).toEqual([]);
    });

    it('still reports a missing database URL', () => {
      expect(collectEnvErrors({ JWT_SECRET: 'dev' })).toContain(
        'DATABASE_URL is required',
      );
    });

    it('requires a long test key when one is configured', () => {
      const errors = collectEnvErrors({
        DATABASE_URL: 'postgresql://x',
        JWT_SECRET: 'dev',
        INTERNAL_TEST_KEY: 'short',
      });
      expect(errors).toContain(
        'INTERNAL_TEST_KEY must be at least 32 characters when set',
      );
    });

    it('validates numeric settings', () => {
      const errors = collectEnvErrors({
        DATABASE_URL: 'postgresql://x',
        JWT_SECRET: 'dev',
        PLATFORM_COMMISSION_PERCENT: '150',
      });
      expect(errors[0]).toMatch(
        /PLATFORM_COMMISSION_PERCENT must be an integer between 0 and 100/,
      );
    });
  });

  it('detects placeholders case-insensitively', () => {
    expect(isPlaceholder('CHAPUBK_TEST-MockKey123')).toBe(true);
    expect(isPlaceholder('d8f3a1c9e2b7')).toBe(false);
  });

  describe('identity settings (phase 2)', () => {
    it('requires TRUST_PROXY in production so client addresses are right', () => {
      const env = validProductionEnv();
      delete env.TRUST_PROXY;
      expect(collectEnvErrors(env)).toContain(
        'TRUST_PROXY is required in production',
      );
    });

    it('accepts hop counts and named ranges, rejects anything else', () => {
      for (const ok of ['0', '2', 'loopback', 'loopback,uniquelocal']) {
        expect(
          collectEnvErrors({ ...validProductionEnv(), TRUST_PROXY: ok }),
        ).toEqual([]);
      }
      for (const bad of ['11', 'yes', '10.0.0.0/8']) {
        expect(
          collectEnvErrors({ ...validProductionEnv(), TRUST_PROXY: bad })
            .length,
        ).toBe(1);
      }
    });

    it('refuses to switch off admin two-step verification or secure cookies in production', () => {
      const env = {
        ...validProductionEnv(),
        ADMIN_MFA_REQUIRED: 'false',
        COOKIE_SECURE: 'false',
      };
      const errors = collectEnvErrors(env).join('\n');
      expect(errors).toMatch(
        /ADMIN_MFA_REQUIRED must not be set in production/,
      );
      expect(errors).toMatch(/COOKIE_SECURE must not be set in production/);
    });

    it('checks ENCRYPTION_KEY shape in development too', () => {
      expect(
        collectEnvErrors({
          DATABASE_URL: 'x',
          JWT_SECRET: 'y',
          ENCRYPTION_KEY: 'short',
        }),
      ).toContain(
        'ENCRYPTION_KEY must be exactly 64 hex characters (32 bytes)',
      );
    });

    it('rejects a money setting that is out of range', () => {
      const errors = collectEnvErrors({
        DATABASE_URL: 'x',
        JWT_SECRET: 'y',
        SELLER_VAT_RATE_PERCENT: '15%',
        PAYOUT_WITHHOLDING_PERCENT: '150',
      }).join('\n');
      expect(errors).toMatch(/SELLER_VAT_RATE_PERCENT must be an integer/);
      expect(errors).toMatch(/PAYOUT_WITHHOLDING_PERCENT must be an integer/);
    });
  });

  describe('learning settings (phase 4)', () => {
    it('requires a certificate signing key in production', () => {
      const env = validProductionEnv();
      delete env.CREDENTIAL_SIGNING_KEY;
      expect(collectEnvErrors(env)).toContain(
        'CREDENTIAL_SIGNING_KEY is required in production',
      );
    });

    it('accepts a PEM key with escaped line breaks, as hosting panels store it', () => {
      expect(credentialKeyError(SIGNING_KEY.replace(/\n/g, '\\n'))).toBeNull();
    });

    it('rejects keys that are not RSA, too short or unreadable', () => {
      const ec = generateKeyPairSync('ec', {
        namedCurve: 'P-256',
      }).privateKey.export({
        type: 'pkcs8',
        format: 'pem',
      }) as string;
      expect(credentialKeyError(ec)).toBe('must be an RSA private key');
      expect(credentialKeyError(rsaPem(1024))).toBe(
        'must be at least 2048 bits',
      );
      expect(credentialKeyError('not a key')).toBe(
        'is not a readable PEM private key',
      );
    });

    it('checks the quiz grace period', () => {
      expect(
        collectEnvErrors({
          DATABASE_URL: 'x',
          JWT_SECRET: 'd',
          QUIZ_SUBMIT_GRACE_SECONDS: '9000',
        }),
      ).toEqual([expect.stringContaining('QUIZ_SUBMIT_GRACE_SECONDS')]);
    });
  });
  describe('interoperability settings (phase 5)', () => {
    it('accepts a full phase 5 production setup', () => {
      const env = {
        ...validProductionEnv(),
        LTI_TOOL_PRIVATE_KEY: rsaPem(2048),
        XAPI_LRS_ENDPOINT: 'https://lrs.example.org/xapi/',
        XAPI_LRS_USERNAME: 'key',
        XAPI_LRS_PASSWORD: 'secret',
        CONTENT_ORIGIN: 'https://content.axumia.com',
        API_CONTRACT_VERSION: '1.2.0',
      };
      expect(collectEnvErrors(env)).toEqual([]);
    });

    it('refuses an unsafe content host, a weak LTI key and a half-set LRS', () => {
      const errors = collectEnvErrors({
        ...validProductionEnv(),
        LTI_TOOL_PRIVATE_KEY: rsaPem(1024),
        XAPI_LRS_ENDPOINT: 'http://lrs.example.org/xapi/',
        CONTENT_ORIGIN: 'https://learn.axumia.com',
        API_CONTRACT_VERSION: 'v1',
        OUTBOUND_ALLOW_PRIVATE: 'true',
      }).join('\n');
      expect(errors).toMatch(/LTI_TOOL_PRIVATE_KEY must be at least 2048 bits/);
      expect(errors).toMatch(/XAPI_LRS_ENDPOINT must use https in production/);
      expect(errors).toMatch(
        /XAPI_LRS_USERNAME and XAPI_LRS_PASSWORD are required/,
      );
      expect(errors).toMatch(/CONTENT_ORIGIN must be its own host/);
      expect(errors).toMatch(/API_CONTRACT_VERSION must look like 1.2.3/);
      expect(errors).toMatch(
        /OUTBOUND_ALLOW_PRIVATE must not be true in production/,
      );
    });
  });
  describe('privacy (phase 7)', () => {
    it('accepts the defaults and sensible values', () => {
      expect(collectEnvErrors(validProductionEnv())).toEqual([]);
      expect(
        collectEnvErrors({
          ...validProductionEnv(),
          PRIVACY_MIN_AGE: '13',
          PRIVACY_CONSENT_AGE: '18',
          LEGAL_TERMS_VERSION: '2027-01-10',
          PRIVACY_PARTICIPATION_GATE: 'off',
        }),
      ).toEqual([]);
    });

    it('rejects ages in the wrong order, bad versions and an unknown gate value', () => {
      const errors = collectEnvErrors({
        ...validProductionEnv(),
        PRIVACY_MIN_AGE: '16',
        PRIVACY_CONSENT_AGE: '13',
        LEGAL_PRIVACY_VERSION: 'v1 <script>',
        PRIVACY_PARTICIPATION_GATE: 'maybe',
        RETENTION_FINANCE_DAYS: '30',
      }).join('\n');
      expect(errors).toMatch(/PRIVACY_MIN_AGE cannot be above/);
      expect(errors).toMatch(/LEGAL_PRIVACY_VERSION must be a short version/);
      expect(errors).toMatch(/PRIVACY_PARTICIPATION_GATE must be on or off/);
      expect(errors).toMatch(/RETENTION_FINANCE_DAYS/);
    });
  });
  describe('logging, metrics and error tracking', () => {
    it('accepts valid settings', () => {
      expect(
        collectEnvErrors({
          ...validProductionEnv(),
          LOG_FORMAT: 'json',
          LOG_LEVEL: 'warn',
          METRICS_TOKEN: 'm'.repeat(40),
          SENTRY_DSN: 'https://abc123@errors.axumia.com/4',
        }),
      ).toEqual([]);
    });

    it('rejects unknown levels and formats, short tokens and bad DSNs', () => {
      const errors = collectEnvErrors({
        ...validProductionEnv(),
        LOG_FORMAT: 'xml',
        LOG_LEVEL: 'loud',
        METRICS_TOKEN: 'short',
        SENTRY_DSN: 'http://errors.axumia.com/4',
      }).join('\n');
      expect(errors).toMatch(/LOG_FORMAT must be json or pretty/);
      expect(errors).toMatch(/LOG_LEVEL must be one of/);
      expect(errors).toMatch(/METRICS_TOKEN must be at least 32/);
      expect(errors).toMatch(/SENTRY_DSN must look like/);
    });

    it('rejects a placeholder metrics token and plain-http DSN in production', () => {
      const errors = collectEnvErrors({
        ...validProductionEnv(),
        METRICS_TOKEN: 'replace-me-with-a-long-random-token-value',
        SENTRY_DSN: 'http://key@errors.axumia.com/4',
      }).join('\n');
      expect(errors).toMatch(/METRICS_TOKEN is still a placeholder/);
      expect(errors).toMatch(/SENTRY_DSN must use https in production/);
    });
  });

  it('accepts the three process roles and rejects anything else', () => {
    for (const role of ['all', 'api', 'worker']) {
      expect(
        collectEnvErrors({ ...validProductionEnv(), APP_ROLE: role }),
      ).toEqual([]);
    }
    expect(
      collectEnvErrors({ ...validProductionEnv(), APP_ROLE: 'web' }).join('\n'),
    ).toMatch(/APP_ROLE must be all, api or worker/);
  });
  it('refuses sample hosts for the public URLs in production', () => {
    const errors = collectEnvErrors({
      ...validProductionEnv(),
      FRONTEND_URL: 'https://learn.example.com',
      API_PUBLIC_URL: 'https://ethiolearn.local',
    }).join('\n');
    expect(errors).toMatch(/FRONTEND_URL still points at a sample host/);
    expect(errors).toMatch(/API_PUBLIC_URL still points at a sample host/);
  });
});
