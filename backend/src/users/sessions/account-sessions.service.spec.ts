import { NotFoundException } from '@nestjs/common';
import {
  AccountSessionsService,
  describeUserAgent,
} from './account-sessions.service';

const user = { id: 'u1', sid: 'fam-current', role: 'student' } as never;

function setup(tokens: unknown[], updated = 1) {
  const prisma = {
    refreshToken: {
      findMany: jest.fn().mockResolvedValue(tokens),
      updateMany: jest.fn().mockResolvedValue({ count: updated }),
    },
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  return {
    svc: new AccountSessionsService(prisma as never, audit as never),
    prisma,
    audit,
  };
}

const t = (
  family: string,
  created: string,
  used: string | null,
  ua: string,
) => ({
  family_id: family,
  user_agent: ua,
  ip: '196.188.1.2',
  amr: ['pwd'],
  created_at: new Date(created),
  last_used_at: used ? new Date(used) : null,
  session_expires_at: new Date('2027-02-01'),
});

const CHROME_WIN =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const SAFARI_IOS =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

describe('account sessions (part 12)', () => {
  it('names common browsers, systems and the phone app', () => {
    expect(describeUserAgent(CHROME_WIN)).toEqual({
      browser: 'Chrome',
      os: 'Windows',
      kind: 'web',
    });
    expect(describeUserAgent(SAFARI_IOS)).toEqual({
      browser: 'Safari',
      os: 'iOS',
      kind: 'web',
    });
    expect(describeUserAgent('Dart/3.6 (dart:io)')).toEqual({
      browser: 'Axumia app',
      os: null,
      kind: 'app',
    });
    expect(describeUserAgent(null)).toEqual({
      browser: null,
      os: null,
      kind: 'unknown',
    });
  });

  it('lists one entry per sign-in, this one first, with the latest activity', async () => {
    const { svc } = setup([
      t('fam-old', '2026-12-01', null, SAFARI_IOS),
      t('fam-current', '2026-12-20', '2026-12-21', CHROME_WIN),
      t('fam-old', '2026-12-10', '2026-12-26', SAFARI_IOS),
    ]);
    const list = await svc.list(user);
    expect(list.map((s) => [s.id, s.current])).toEqual([
      ['fam-current', true],
      ['fam-old', false],
    ]);
    expect(list[1].signed_in_at).toEqual(new Date('2026-12-01'));
    expect(list[1].last_active_at).toEqual(new Date('2026-12-26'));
    expect(list[1].os).toBe('iOS');
  });

  it('signs out only the person’s own sessions, and records it', async () => {
    const { svc, prisma, audit } = setup([]);
    await svc.revoke(user, 'fam-old');
    expect(prisma.refreshToken.updateMany.mock.calls[0][0].where).toEqual({
      user_id: 'u1',
      family_id: 'fam-old',
      revoked_at: null,
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'auth.session_revoked' }),
    );
    const { svc: none } = setup([], 0);
    await expect(none.revoke(user, 'someone-elses')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('signs out everywhere else and keeps this sign-in', async () => {
    const { svc, prisma } = setup([
      t('fam-current', '2026-12-20', null, CHROME_WIN),
      t('fam-a', '2026-12-20', null, CHROME_WIN),
      t('fam-b', '2026-12-20', null, SAFARI_IOS),
    ]);
    await expect(svc.revokeOthers(user)).resolves.toEqual({ revoked: 2 });
    expect(prisma.refreshToken.updateMany.mock.calls[0][0].where).toEqual({
      user_id: 'u1',
      revoked_at: null,
      family_id: { not: 'fam-current' },
    });
  });
});
