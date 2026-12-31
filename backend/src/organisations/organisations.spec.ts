import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { OrganisationsService, mayManage } from './organisations.service';

function setup(overrides: Record<string, unknown> = {}) {
  const prisma = {
    organisation: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'o',
        name: 'Acme',
        seat_limit: 3,
        status: 'active',
      }),
    },
    orgMember: {
      findUnique: jest.fn().mockResolvedValue({ role: 'admin' }),
      count: jest.fn().mockResolvedValue(2),
    },
    orgInvite: {
      count: jest.fn().mockResolvedValue(0),
      updateMany: jest.fn(),
      create: jest.fn(),
    },
    user: {
      findUnique: jest.fn().mockResolvedValue({ first_name: 'Hanna' }),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    ...overrides,
  };
  const queue = { add: jest.fn().mockResolvedValue(undefined) };
  const config = { get: jest.fn().mockReturnValue('https://axumia.test') };
  return {
    svc: new OrganisationsService(
      prisma as never,
      config as never,
      queue as never,
    ),
    prisma,
    queue,
  };
}

describe('organisations (part 33)', () => {
  it('lets owners manage everyone and admins everyone but owners', () => {
    expect(mayManage('owner', 'owner')).toBe(true);
    expect(mayManage('admin', 'member')).toBe(true);
    expect(mayManage('admin', 'owner')).toBe(false);
    expect(mayManage('member', 'member')).toBe(false);
    expect(mayManage(null)).toBe(false);
  });

  it('invites within the seats and says what the organisation will see', async () => {
    const { svc, queue, prisma } = setup();
    await expect(
      svc.invite(
        'o',
        { id: 'a', role: 'student' },
        ['New@Example.com'],
        'member',
      ),
    ).resolves.toEqual({
      invited: ['new@example.com'],
      already_members: [],
    });
    const email = queue.add.mock.calls[0][1];
    expect(email.html).toContain('can see your progress');
    expect(email.html).not.toContain('token_hash');
    // Only the hash of the link's token is stored
    expect(prisma.orgInvite.create.mock.calls[0][0].data.token_hash).toMatch(
      /^[0-9a-f]{64}$/,
    );
  });

  it('refuses more invitations than seats left', async () => {
    const { svc } = setup();
    await expect(
      svc.invite(
        'o',
        { id: 'a', role: 'student' },
        ['a@x.io', 'b@x.io'],
        'member',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('does not let an admin invite an owner, or an outsider see the organisation', async () => {
    const { svc, prisma } = setup();
    await expect(
      svc.invite('o', { id: 'a', role: 'student' }, ['c@x.io'], 'owner'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    prisma.orgMember.findUnique.mockResolvedValue(null);
    await expect(
      svc.overview('o', { id: 'z', role: 'student' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('lets someone join only with the invited email address', async () => {
    const { svc, prisma } = setup();
    Object.assign(prisma, {
      orgInvite: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'i',
          org_id: 'o',
          email: 'abel@example.com',
          role: 'member',
          accepted_at: null,
          revoked_at: null,
          expires_at: new Date(Date.now() + 86_400_000),
          org: { id: 'o', name: 'Acme', status: 'active' },
        }),
      },
    });
    prisma.user.findUnique.mockResolvedValue({
      email: 'someone@else.com',
      is_email_verified: true,
    });
    await expect(svc.acceptInvite('t'.repeat(30), 'u')).rejects.toThrow(
      'another email address',
    );
  });
});
