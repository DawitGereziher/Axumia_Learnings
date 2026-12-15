import { createRateLimitBypass } from '../../../../D-auth/utils/rateLimitBypass';

/**
 * True only when the caller presents the configured INTERNAL_TEST_KEY outside production.
 * Used by automated regression runs to skip waiting periods (for example the course pace check).
 * The same rules as the rate-limit bypass apply: no default key, never in production,
 * key of at least 32 characters, constant-time comparison.
 */
export function isInternalTestRequest(
  providedKey: string | undefined,
  env: Record<string, string | undefined> = process.env,
): boolean {
  return createRateLimitBypass(env)({
    headers: { 'x-internal-test-key': providedKey },
  });
}
