import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ROLES_KEY } from '../common/decorators/roles.decorator';
import {
  IS_PUBLIC_KEY,
  REQUIRE_MFA_KEY,
  REQUIRE_VERIFIED_EMAIL_KEY,
} from './identity.decorators';
import { AuthError, SessionAuthService } from './session-auth.service';
import { AuditService } from './audit.service';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { adminAreaFor, adminMayUse } from '../admin/admin-areas';

/** Whether admin routes need a session that passed two-step verification. On unless ADMIN_MFA_REQUIRED=false. */
export function adminMfaRequired(env: NodeJS.ProcessEnv = process.env) {
  return env.ADMIN_MFA_REQUIRED !== 'false';
}

function deny(status: 401 | 403, code: string, message: string): never {
  const body = { statusCode: status, code, message };
  if (status === 401) throw new UnauthorizedException(body);
  throw new ForbiddenException(body);
}

/**
 * Global guard: every HTTP route needs a valid session unless marked @Public().
 * Then, in order: @Roles (role read from the database), the admin's areas for admin-only routes
 * (admin/admin-areas.ts), two-step verification for admin routes and @RequireMfa, and
 * @RequireVerifiedEmail.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionAuthService,
    private readonly audit: AuditService,
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  /** The admin's areas (empty: every area). Read per request, so a change applies at once. */
  private async adminAreas(userId: string): Promise<string[]> {
    if (!this.prisma) return [];
    const row = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { admin_areas: true },
    });
    return row?.admin_areas ?? [];
  }

  /** Signed-in people refused by role or two-step verification are recorded (ASVS 16.3.2). */
  private async denyRecorded(
    req: Request,
    user: AuthUser,
    code: string,
    message: string,
  ): Promise<never> {
    await this.audit.record({
      action: 'access.denied',
      actor: user,
      outcome: 'denied',
      metadata: { code, method: req.method, path: req.path },
      req,
    });
    return deny(403, code, message);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const req = context
      .switchToHttp()
      .getRequest<Request & { user?: unknown }>();
    const targets = [context.getHandler(), context.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(
      IS_PUBLIC_KEY,
      targets,
    );

    let user: Awaited<ReturnType<SessionAuthService['authenticate']>> = null;
    try {
      user = await this.sessions.authenticate(req);
    } catch (err) {
      if (isPublic) {
        // A stale or broken token on a public page is treated as signed out, not as an error.
        user = null;
      } else if (err instanceof AuthError) {
        deny(err.status === 403 ? 403 : 401, err.code, err.message);
      } else {
        throw err;
      }
    }

    if (user) req.user = user;
    if (isPublic) return true;
    if (!user) deny(401, 'NO_TOKEN', 'Sign in to continue');

    const roles = this.reflector.getAllAndOverride<string[]>(
      ROLES_KEY,
      targets,
    );
    if (roles && roles.length > 0 && !roles.includes(user.role)) {
      await this.denyRecorded(
        req,
        user,
        'FORBIDDEN_ROLE',
        'You do not have access to this',
      );
    }

    const adminOnly =
      roles && roles.length > 0 && roles.every((r) => r === 'admin');
    if (adminOnly) {
      const areas = await this.adminAreas(user.id);
      if (areas.length > 0) {
        const routePath =
          (req as Request & { route?: { path?: string } }).route?.path ??
          req.path;
        const area = adminAreaFor(req.method, routePath);
        if (!adminMayUse(areas, area)) {
          await this.denyRecorded(
            req,
            user,
            'FORBIDDEN_ADMIN_AREA',
            'Your admin access does not include this area',
          );
        }
      }
    }
    const needsMfa =
      this.reflector.getAllAndOverride<boolean>(REQUIRE_MFA_KEY, targets) ||
      (adminOnly && adminMfaRequired());
    if (needsMfa && !user.mfa) {
      await this.denyRecorded(
        req,
        user,
        'MFA_REQUIRED',
        'Turn on two-step verification and sign in with it to do this',
      );
    }

    if (
      this.reflector.getAllAndOverride<boolean>(
        REQUIRE_VERIFIED_EMAIL_KEY,
        targets,
      ) &&
      !user.isEmailVerified
    ) {
      deny(403, 'EMAIL_NOT_VERIFIED', 'Please verify your email address first');
    }
    return true;
  }
}
