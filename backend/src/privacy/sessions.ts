import { Prisma } from '@prisma/client';

/** Signs a user out everywhere: revokes refresh tokens and invalidates access tokens. */
export async function endAllSessions(
  tx: Prisma.TransactionClient,
  userId: string,
  reason: string,
) {
  await tx.user.update({
    where: { id: userId },
    data: { token_version: { increment: 1 } },
    select: { id: true },
  });
  await tx.refreshToken.updateMany({
    where: { user_id: userId, revoked_at: null },
    data: { revoked_at: new Date(), revoked_reason: reason.slice(0, 50) },
  });
}

/** Where a request came from, for consent records. */
export interface RequestContext {
  ip?: string | null;
  userAgent?: string | null;
}

export function contextOf(req?: {
  ip?: string;
  headers?: Record<string, unknown>;
}): RequestContext {
  const ua = req?.headers?.['user-agent'];
  return {
    ip: req?.ip ? String(req.ip).slice(0, 64) : null,
    userAgent: typeof ua === 'string' ? ua.slice(0, 512) : null,
  };
}
