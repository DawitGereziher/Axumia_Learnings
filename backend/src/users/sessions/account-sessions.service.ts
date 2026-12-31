import { Injectable, NotFoundException } from '@nestjs/common';
import type { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../identity/audit.service';
import type { AuthUser } from '../../common/decorators/current-user.decorator';

export interface AccountSession {
  /** The sign-in's id (refresh token family) */
  id: string;
  current: boolean;
  browser: string | null;
  os: string | null;
  /** Web browser or the Axumia phone app */
  kind: 'web' | 'app' | 'unknown';
  ip: string | null;
  signed_in_at: Date;
  last_active_at: Date;
  expires_at: Date;
  /** How they signed in: password, two-step, Google… (RFC 8176 amr) */
  methods: string[];
}

/** A short device description from a User-Agent header, without any library. */
export function describeUserAgent(ua?: string | null): {
  browser: string | null;
  os: string | null;
  kind: AccountSession['kind'];
} {
  if (!ua) return { browser: null, os: null, kind: 'unknown' };
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /iPhone|iPad|iPod/.test(ua)
      ? 'iOS'
      : /Android/.test(ua)
        ? 'Android'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'macOS'
          : /CrOS/.test(ua)
            ? 'ChromeOS'
            : /Linux/.test(ua)
              ? 'Linux'
              : null;
  if (/^Dart\/|Flutter|AxumiaApp/i.test(ua)) {
    return { browser: 'Axumia app', os, kind: 'app' };
  }
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/.test(ua)
      ? 'Opera'
      : /SamsungBrowser/.test(ua)
        ? 'Samsung Internet'
        : /Firefox\/|FxiOS/.test(ua)
          ? 'Firefox'
          : /Chrome\/|CriOS/.test(ua)
            ? 'Chrome'
            : /Safari\//.test(ua)
              ? 'Safari'
              : null;
  return { browser, os, kind: browser ? 'web' : 'unknown' };
}

/**
 * The places an account is signed in (platform checklist part 12). One sign-in is one refresh
 * token family; signing one out revokes its tokens, which also stops its access token at once
 * (SessionAuthService checks that the family is still active).
 */
@Injectable()
export class AccountSessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(user: AuthUser): Promise<AccountSession[]> {
    const tokens = await this.prisma.refreshToken.findMany({
      where: {
        user_id: user.id,
        revoked_at: null,
        session_expires_at: { gt: new Date() },
      },
      select: {
        family_id: true,
        user_agent: true,
        ip: true,
        amr: true,
        created_at: true,
        last_used_at: true,
        session_expires_at: true,
      },
      orderBy: { created_at: 'asc' },
      take: 500,
    });
    const families = new Map<string, AccountSession>();
    for (const t of tokens) {
      const seen = t.last_used_at ?? t.created_at;
      const existing = families.get(t.family_id);
      if (!existing) {
        families.set(t.family_id, {
          id: t.family_id,
          current: t.family_id === user.sid,
          ...describeUserAgent(t.user_agent),
          ip: t.ip,
          signed_in_at: t.created_at,
          last_active_at: seen,
          expires_at: t.session_expires_at,
          methods: t.amr,
        });
      } else {
        // Later tokens of the same sign-in show where and when it was used last
        if (seen > existing.last_active_at) {
          existing.last_active_at = seen;
          existing.ip = t.ip ?? existing.ip;
          Object.assign(existing, describeUserAgent(t.user_agent ?? null));
        }
      }
    }
    return [...families.values()].sort(
      (a, b) =>
        Number(b.current) - Number(a.current) ||
        b.last_active_at.getTime() - a.last_active_at.getTime(),
    );
  }

  /** Signs out one sign-in of the user's own. */
  async revoke(user: AuthUser, familyId: string, req?: Request) {
    const result = await this.prisma.refreshToken.updateMany({
      where: { user_id: user.id, family_id: familyId, revoked_at: null },
      data: {
        revoked_at: new Date(),
        revoked_reason: 'user_signed_out_session',
      },
    });
    if (result.count === 0) throw new NotFoundException('Session not found');
    await this.audit.record({
      action: 'auth.session_revoked',
      actor: user,
      targetType: 'session',
      targetId: familyId,
      metadata: { current: familyId === user.sid },
      req,
    });
    return { revoked: true, current: familyId === user.sid };
  }

  /** Signs out every other sign-in and keeps this one. */
  async revokeOthers(user: AuthUser, req?: Request) {
    const others = (await this.list(user)).filter((s) => !s.current).length;
    await this.prisma.refreshToken.updateMany({
      where: {
        user_id: user.id,
        revoked_at: null,
        ...(user.sid ? { family_id: { not: user.sid } } : {}),
      },
      data: {
        revoked_at: new Date(),
        revoked_reason: 'user_signed_out_others',
      },
    });
    await this.audit.record({
      action: 'auth.other_sessions_revoked',
      actor: user,
      targetType: 'user',
      targetId: user.id,
      metadata: { sessions: others },
      req,
    });
    return { revoked: others };
  }
}
