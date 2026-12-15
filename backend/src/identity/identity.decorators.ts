import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'identity:isPublic';
export const REQUIRE_VERIFIED_EMAIL_KEY = 'identity:requireVerifiedEmail';
export const REQUIRE_MFA_KEY = 'identity:requireMfa';

/**
 * Marks a route (or controller) as reachable without signing in. Every other route needs a
 * valid session: the global AuthGuard denies by default (OWASP ASVS 8.1).
 * On a public route a valid session is still read, so handlers can personalise the answer.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Only people who confirmed their email address (403 EMAIL_NOT_VERIFIED otherwise). */
export const RequireVerifiedEmail = () =>
  SetMetadata(REQUIRE_VERIFIED_EMAIL_KEY, true);

/**
 * Only sessions that passed two-step verification (403 MFA_REQUIRED otherwise).
 * Admin routes need it without this decorator; see AuthGuard.
 */
export const RequireMfa = () => SetMetadata(REQUIRE_MFA_KEY, true);
