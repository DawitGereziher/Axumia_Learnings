import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Controller, Get } from '@nestjs/common';
import { AuthGuard } from './auth.guard';
import { AuthError } from './session-auth.service';
import {
  Public,
  RequireMfa,
  RequireVerifiedEmail,
} from './identity.decorators';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('t')
class TestController {
  @Public() @Get('open') open() {}
  @Get('private') private() {}
  @Roles('instructor', 'admin') @Get('teach') teach() {}
  @Roles('admin') @Get('admin') admin() {}
  @RequireMfa() @Get('mfa') mfa() {}
  @RequireVerifiedEmail() @Get('verified') verified() {}
}

const baseUser = {
  id: 'u1',
  email: 'a@b.com',
  name: 'A',
  role: 'student',
  isEmailVerified: true,
  sid: 's1',
  amr: ['pwd'],
  mfa: false,
  source: 'bearer' as const,
};

function ctx(handler: keyof TestController, req: Record<string, unknown> = {}) {
  const request: Record<string, unknown> = {
    method: 'GET',
    path: `/t/${String(handler)}`,
    headers: {},
    ...req,
  };
  return {
    request,
    context: {
      getType: () => 'http',
      // eslint-disable-next-line @typescript-eslint/unbound-method -- the guard reads metadata from the handler reference
      getHandler: () => TestController.prototype[handler],
      getClass: () => TestController,
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext,
  };
}

function guard(authenticate: jest.Mock, adminAreas?: string[]) {
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const prisma = adminAreas
    ? {
        user: {
          findUnique: jest.fn().mockResolvedValue({ admin_areas: adminAreas }),
        },
      }
    : undefined;
  const g = new AuthGuard(
    new Reflector(),
    { authenticate } as never,
    audit as never,
    prisma as never,
  );
  return { g, audit };
}

async function code(p: Promise<unknown>) {
  try {
    await p;
    return 'allowed';
  } catch (e) {
    const res = (
      e as UnauthorizedException | ForbiddenException
    ).getResponse() as { code: string };
    return `${(e as UnauthorizedException).getStatus()} ${res.code}`;
  }
}

describe('AuthGuard admin areas (part 9)', () => {
  const admin = { ...baseUser, role: 'admin', mfa: true };

  it('lets a limited admin use only routes of their areas', async () => {
    const { g, audit } = guard(jest.fn().mockResolvedValue(admin), ['finance']);
    const finance = ctx('admin', { route: { path: '/api/admin/payouts/all' } });
    expect(await code(g.canActivate(finance.context))).toBe('allowed');
    const kyc = ctx('admin', { route: { path: '/api/admin/kyc/pending' } });
    expect(await code(g.canActivate(kyc.context))).toBe(
      '403 FORBIDDEN_ADMIN_AREA',
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'access.denied' }),
    );
  });

  it('keeps unknown admin routes for full admins', async () => {
    const { g } = guard(jest.fn().mockResolvedValue(admin), ['support']);
    const other = ctx('admin', { route: { path: '/api/admin/audit-logs' } });
    expect(await code(g.canActivate(other.context))).toBe(
      '403 FORBIDDEN_ADMIN_AREA',
    );
    const { g: full } = guard(jest.fn().mockResolvedValue(admin), []);
    expect(await code(full.canActivate(other.context))).toBe('allowed');
  });

  it('does not limit routes that other roles share', async () => {
    const { g } = guard(jest.fn().mockResolvedValue(admin), ['finance']);
    expect(await code(g.canActivate(ctx('teach').context))).toBe('allowed');
  });
});

describe('AuthGuard (deny by default)', () => {
  const env = process.env.ADMIN_MFA_REQUIRED;
  afterEach(() => {
    process.env.ADMIN_MFA_REQUIRED = env;
  });

  it('lets anyone reach a @Public route and still reads a valid session', async () => {
    const { g } = guard(jest.fn().mockResolvedValue(baseUser));
    const { context, request } = ctx('open');
    await expect(g.canActivate(context)).resolves.toBe(true);
    expect(request.user).toEqual(baseUser);
  });

  it('treats a broken token on a public route as signed out', async () => {
    const { g } = guard(
      jest.fn().mockRejectedValue(new AuthError(401, 'INVALID_TOKEN', 'x')),
    );
    const { context, request } = ctx('open');
    await expect(g.canActivate(context)).resolves.toBe(true);
    expect(request.user).toBeUndefined();
  });

  it('refuses routes without @Public when nobody is signed in', async () => {
    const { g } = guard(jest.fn().mockResolvedValue(null));
    expect(await code(g.canActivate(ctx('private').context))).toBe(
      '401 NO_TOKEN',
    );
  });

  it('passes through the reason a session was refused', async () => {
    const { g } = guard(
      jest.fn().mockRejectedValue(new AuthError(401, 'SESSION_REVOKED', 'x')),
    );
    expect(await code(g.canActivate(ctx('private').context))).toBe(
      '401 SESSION_REVOKED',
    );
    const { g: g2 } = guard(
      jest.fn().mockRejectedValue(new AuthError(403, 'CSRF_FAILED', 'x')),
    );
    expect(await code(g2.canActivate(ctx('private').context))).toBe(
      '403 CSRF_FAILED',
    );
  });

  it('checks the role and records the refusal', async () => {
    const { g, audit } = guard(jest.fn().mockResolvedValue(baseUser));
    expect(await code(g.canActivate(ctx('teach').context))).toBe(
      '403 FORBIDDEN_ROLE',
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'access.denied', outcome: 'denied' }),
    );
    const { g: g2 } = guard(
      jest.fn().mockResolvedValue({ ...baseUser, role: 'instructor' }),
    );
    expect(await code(g2.canActivate(ctx('teach').context))).toBe('allowed');
  });

  it('requires two-step verification on admin-only routes', async () => {
    delete process.env.ADMIN_MFA_REQUIRED;
    const admin = { ...baseUser, role: 'admin' };
    const { g } = guard(jest.fn().mockResolvedValue(admin));
    expect(await code(g.canActivate(ctx('admin').context))).toBe(
      '403 MFA_REQUIRED',
    );
    const { g: g2 } = guard(
      jest.fn().mockResolvedValue({ ...admin, mfa: true }),
    );
    expect(await code(g2.canActivate(ctx('admin').context))).toBe('allowed');
    // Routes open to instructors too do not demand it.
    const { g: g3 } = guard(jest.fn().mockResolvedValue(admin));
    expect(await code(g3.canActivate(ctx('teach').context))).toBe('allowed');
  });

  it('lets development switch the admin requirement off', async () => {
    process.env.ADMIN_MFA_REQUIRED = 'false';
    const { g } = guard(
      jest.fn().mockResolvedValue({ ...baseUser, role: 'admin' }),
    );
    expect(await code(g.canActivate(ctx('admin').context))).toBe('allowed');
  });

  it('honours @RequireMfa and @RequireVerifiedEmail', async () => {
    const { g } = guard(jest.fn().mockResolvedValue(baseUser));
    expect(await code(g.canActivate(ctx('mfa').context))).toBe(
      '403 MFA_REQUIRED',
    );
    const { g: g2 } = guard(
      jest.fn().mockResolvedValue({ ...baseUser, isEmailVerified: false }),
    );
    expect(await code(g2.canActivate(ctx('verified').context))).toBe(
      '403 EMAIL_NOT_VERIFIED',
    );
    const { g: g3 } = guard(jest.fn().mockResolvedValue(baseUser));
    expect(await code(g3.canActivate(ctx('verified').context))).toBe('allowed');
  });
});
