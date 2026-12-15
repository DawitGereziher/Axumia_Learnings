import { Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../common/decorators/current-user.decorator';

// D-auth is plain JavaScript; these are the pieces the API shares with it so both apply the same rules.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const accessToken = require('../../../D-auth/core/accessToken') as {
  AuthError: new (
    status: number,
    code: string,
    message: string,
  ) => Error & { status: number; code: string };
  authenticateRequestToken: (
    req: Request,
    opts?: { env?: NodeJS.ProcessEnv; requireCsrf?: boolean },
  ) => { claims: AccessClaims; source: 'bearer' | 'cookie' } | null;
  resolveSessionUser: (
    claims: AccessClaims,
    state: SessionState | null,
  ) => AuthUser;
};

export const AuthError = accessToken.AuthError;
export type AuthErrorInstance = InstanceType<typeof AuthError>;

export interface AccessClaims {
  sub: string;
  sid: string;
  tv: number;
  amr?: string[];
  [key: string]: unknown;
}

interface SessionState {
  id: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  role: string;
  is_email_verified: boolean;
  status: string;
  token_version: number;
  session_active: boolean;
}

/**
 * Turns the access token on a request into the signed-in user, checking the database each time:
 * the account is active, the token version still matches (password change, suspension and role change
 * raise it) and the session has not been signed out or revoked. Role and email-verified status come
 * from the database, not from the token, so changes apply at once.
 */
@Injectable()
export class SessionAuthService {
  constructor(private readonly prisma: PrismaService) {}

  /** @returns the user, or null when the request carries no token. Throws AuthError when it is invalid. */
  async authenticate(
    req: Request,
  ): Promise<(AuthUser & { source: 'bearer' | 'cookie' }) | null> {
    const result = accessToken.authenticateRequestToken(req, {
      env: process.env,
    });
    if (!result) return null;
    const rows = await this.prisma.$queryRaw<SessionState[]>`
      SELECT u.id, u.email, u.first_name, u.last_name, u.role, u.is_email_verified, u.status, u.token_version,
             EXISTS (SELECT 1 FROM refresh_tokens r
                      WHERE r.family_id = ${result.claims.sid}::uuid AND r.user_id = u.id
                        AND r.revoked_at IS NULL AND r.session_expires_at > NOW()) AS session_active
        FROM users u
       WHERE u.id = ${result.claims.sub}::uuid`;
    const user = accessToken.resolveSessionUser(result.claims, rows[0] ?? null);
    return { ...user, source: result.source };
  }
}
