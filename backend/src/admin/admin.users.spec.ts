import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { AdminService } from './admin.service';

const actor = { id: 'admin1', email: 'a@x.io', role: 'admin' } as never;

function build(before: Record<string, unknown> | null) {
  const tx = {
    user: {
      findUnique: jest.fn().mockResolvedValue(before),
      update: jest.fn().mockResolvedValue({ id: 'u1' }),
    },
    refreshToken: { updateMany: jest.fn().mockResolvedValue({ count: 2 }) },
    instructorProfile: { upsert: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  const audit = { recordIn: jest.fn().mockResolvedValue(undefined) };
  const svc = new AdminService(
    prisma as never,
    {} as never,
    audit as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  return { svc, tx, audit };
}

describe('AdminService user management', () => {
  it('refuses to change your own role', async () => {
    const { svc } = build({ role: 'student' });
    await expect(
      svc.updateUserRole(actor, 'admin1', 'student'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('changing a role ends sessions, creates an instructor profile and is audited', async () => {
    const { svc, tx, audit } = build({ role: 'student' });
    await svc.updateUserRole(actor, 'u1', 'instructor');
    expect(tx.user.update.mock.calls[0][0].data).toEqual({
      role: 'instructor',
      token_version: { increment: 1 },
      admin_areas: [],
    });
    expect(
      tx.refreshToken.updateMany.mock.calls[0][0].data.revoked_reason,
    ).toBe('role_changed');
    expect(tx.instructorProfile.upsert).toHaveBeenCalled();
    expect(audit.recordIn.mock.calls[0][1]).toMatchObject({
      action: 'admin.user.role_changed',
      targetId: 'u1',
      metadata: { from: 'student', to: 'instructor' },
    });
  });

  it('suspending ends sessions and records the reason', async () => {
    const { svc, tx, audit } = build({ status: 'active' });
    await svc.setUserStatus(actor, 'u1', 'suspended', 'fraud report');
    expect(tx.user.update.mock.calls[0][0].data.token_version).toEqual({
      increment: 1,
    });
    expect(tx.refreshToken.updateMany).toHaveBeenCalled();
    expect(audit.recordIn.mock.calls[0][1]).toMatchObject({
      action: 'admin.user.suspended',
      metadata: { reason: 'fraud report' },
    });
  });

  it('reactivating does not touch sessions', async () => {
    const { svc, tx, audit } = build({ status: 'suspended' });
    await svc.setUserStatus(actor, 'u1', 'active', undefined);
    expect(tx.refreshToken.updateMany).not.toHaveBeenCalled();
    expect(audit.recordIn.mock.calls[0][1].action).toBe(
      'admin.user.reactivated',
    );
  });

  it('refuses deleted accounts and self-suspension', async () => {
    await expect(
      build({ status: 'deleted' }).svc.setUserStatus(
        actor,
        'u1',
        'active',
        undefined,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      build({ status: 'active' }).svc.setUserStatus(
        actor,
        'admin1',
        'suspended',
        undefined,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('AdminService admin areas (part 9)', () => {
  const actor = { id: 'boss', role: 'admin' } as never;

  function buildAreas(target: { role: string; admin_areas: string[] } | null) {
    const tx = {
      user: {
        findUnique: jest.fn().mockResolvedValue(target),
        update: jest
          .fn()
          .mockImplementation(({ data }) => ({ id: 'u2', ...data })),
      },
    };
    const prisma = { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) };
    const audit = { recordIn: jest.fn().mockResolvedValue(undefined) };
    const svc = new AdminService(
      prisma as never,
      {} as never,
      audit as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    return { svc, tx, audit };
  }

  it('limits another admin and records it', async () => {
    const { svc, tx, audit } = buildAreas({ role: 'admin', admin_areas: [] });
    await svc.setAdminAreas(actor, 'u2', ['finance', 'finance', 'kyc']);
    expect(tx.user.update.mock.calls[0][0].data).toEqual({
      admin_areas: ['finance', 'kyc'],
    });
    expect(audit.recordIn).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        action: 'admin.user.areas_changed',
        metadata: { from: [], to: ['finance', 'kyc'] },
      }),
    );
  });

  it('refuses your own account and non-admins', async () => {
    const { svc } = buildAreas({ role: 'student', admin_areas: [] });
    await expect(svc.setAdminAreas(actor, 'boss', ['kyc'])).rejects.toThrow(
      /own admin areas/,
    );
    await expect(svc.setAdminAreas(actor, 'u2', ['kyc'])).rejects.toThrow(
      /Only admins/,
    );
  });
});
