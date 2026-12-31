import { BadRequestException } from '@nestjs/common';
import { NotificationPreferencesService } from './notification-preferences.service';

function setup(
  row: {
    email_off: string[];
    push_off: string[];
    digest: string;
  } | null = null,
) {
  const store: Record<
    string,
    { email_off: string[]; push_off: string[]; digest: string }
  > = {};
  if (row) store.u1 = row;
  const prisma = {
    notificationSetting: {
      findUnique: jest.fn(({ where }) =>
        Promise.resolve(store[where.user_id] ?? null),
      ),
      upsert: jest.fn(({ where, create, update }) => {
        store[where.user_id] = store[where.user_id]
          ? { ...store[where.user_id], ...update }
          : { email_off: [], push_off: [], digest: 'off', ...create };
        return Promise.resolve(store[where.user_id]);
      }),
    },
  };
  const config = {
    get: (k: string) =>
      k === 'JWT_SECRET' ? 'secret-0123456789abcdef0123456789' : undefined,
  };
  return {
    svc: new NotificationPreferencesService(prisma as never, config as never),
    store,
  };
}

describe('NotificationPreferencesService (part 8)', () => {
  it('defaults to every email and push on, no digest', async () => {
    const { svc } = setup();
    expect(await svc.get('u1')).toEqual({
      email_off: [],
      push_off: [],
      digest: 'off',
    });
    expect(await svc.allowsEmail('u1', 'bookings')).toBe(true);
  });

  it('stores choices without duplicates and honours them', async () => {
    const { svc } = setup();
    await svc.update('u1', {
      email_off: ['bookings', 'bookings'],
      digest: 'weekly',
    });
    expect(await svc.get('u1')).toEqual({
      email_off: ['bookings'],
      push_off: [],
      digest: 'weekly',
    });
    expect(await svc.allowsEmail('u1', 'bookings')).toBe(false);
    expect(await svc.allowsPush('u1', 'bookings')).toBe(true);
  });

  it('never lets account messages be turned off', async () => {
    const { svc } = setup({
      email_off: ['bookings'],
      push_off: ['bookings'],
      digest: 'off',
    });
    expect(await svc.allowsEmail('u1', 'account')).toBe(true);
    expect(await svc.allowsPush('u1', 'account')).toBe(true);
  });

  it('unsubscribes with a signed token, and the same token twice is fine', async () => {
    const { svc, store } = setup();
    const token = svc.unsubscribeToken('u1', 'payments');
    await expect(svc.unsubscribe(token)).resolves.toEqual({
      category: 'payments',
    });
    await svc.unsubscribe(token);
    expect(store.u1.email_off).toEqual(['payments']);
  });

  it('refuses a token that was changed', async () => {
    const { svc } = setup();
    const [, sig] = svc.unsubscribeToken('u1', 'payments').split('.');
    const forged = `${Buffer.from('u2:payments').toString('base64url')}.${sig}`;
    await expect(svc.unsubscribe(forged)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    const other = `${Buffer.from('u1:account').toString('base64url')}.${sig}`;
    await expect(svc.unsubscribe(other)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(svc.unsubscribe('nonsense')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
