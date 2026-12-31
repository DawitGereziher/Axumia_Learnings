import { NotFoundException } from '@nestjs/common';
import {
  INBOX_PAGE_SIZE,
  NotificationsInboxService,
  safeInboxLink,
} from './notifications-inbox.service';

function prismaMock() {
  return {
    notification: {
      create: jest.fn().mockResolvedValue({}),
      createMany: jest.fn().mockResolvedValue({ count: 0 }),
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      count: jest.fn().mockResolvedValue(0),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
  };
}

describe('NotificationsInboxService', () => {
  it('writes an entry for the user', async () => {
    const prisma = prismaMock();
    await new NotificationsInboxService(prisma as never).notify('u1', {
      type: 'booking_confirmed',
      title: 'Confirmed',
      body: 'Your session is confirmed.',
      link: '/my-courses',
    });
    expect(prisma.notification.create).toHaveBeenCalledWith({
      data: {
        user_id: 'u1',
        type: 'booking_confirmed',
        title: 'Confirmed',
        body: 'Your session is confirmed.',
        link: '/my-courses',
      },
    });
  });

  it('never throws, and skips a missing user', async () => {
    const prisma = prismaMock();
    prisma.notification.create.mockRejectedValue(new Error('db down'));
    const inbox = new NotificationsInboxService(prisma as never);
    await expect(
      inbox.notify('u1', { type: 't', title: 'x', body: 'y' }),
    ).resolves.toBeUndefined();
    await inbox.notify(null, { type: 't', title: 'x', body: 'y' });
    expect(prisma.notification.create).toHaveBeenCalledTimes(1);

    prisma.notification.createMany.mockRejectedValue(new Error('db down'));
    await expect(
      inbox.notifyMany(['a', 'b'], { type: 't', title: 'x', body: 'y' }),
    ).resolves.toBeUndefined();
  });

  it('notifyMany de-duplicates users and writes nothing for none', async () => {
    const prisma = prismaMock();
    const inbox = new NotificationsInboxService(prisma as never);
    await inbox.notifyMany([], { type: 't', title: 'x', body: 'y' });
    expect(prisma.notification.createMany).not.toHaveBeenCalled();
    await inbox.notifyMany(['a', 'a', 'b'], {
      type: 't',
      title: 'x',
      body: 'y',
    });
    const rows = prisma.notification.createMany.mock.calls[0][0].data;
    expect(rows.map((r: { user_id: string }) => r.user_id)).toEqual(['a', 'b']);
  });

  it('keeps only links inside the app', () => {
    expect(safeInboxLink('/admin')).toBe('/admin');
    expect(safeInboxLink('https://evil.test/x')).toBeNull();
    expect(safeInboxLink('//evil.test')).toBeNull();
    expect(safeInboxLink('/\\evil.test')).toBeNull();
    expect(safeInboxLink('javascript:alert(1)')).toBeNull();
    expect(safeInboxLink(undefined)).toBeNull();
  });

  it('lists the user own entries newest first, 30 a page, with the unread count', async () => {
    const prisma = prismaMock();
    prisma.notification.count
      .mockResolvedValueOnce(65)
      .mockResolvedValueOnce(4);
    const page = await new NotificationsInboxService(prisma as never).list(
      'u1',
      '2',
    );
    const args = prisma.notification.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ user_id: 'u1' });
    expect(args.orderBy[0]).toEqual({ created_at: 'desc' });
    expect(args.skip).toBe(INBOX_PAGE_SIZE);
    expect(args.take).toBe(30);
    expect(page).toMatchObject({
      total: 65,
      unread: 4,
      page: 2,
      hasMore: true,
    });
  });

  it('treats a bad page number as page 1', async () => {
    const prisma = prismaMock();
    await new NotificationsInboxService(prisma as never).list('u1', 'abc');
    expect(prisma.notification.findMany.mock.calls[0][0].skip).toBe(0);
  });

  it('marks only the user own entry read; another user entry is 404', async () => {
    const prisma = prismaMock();
    const inbox = new NotificationsInboxService(prisma as never);
    await expect(inbox.markRead('u1', 'n-other')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.notification.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'n-other', user_id: 'u1' } }),
    );
    expect(prisma.notification.updateMany).not.toHaveBeenCalled();

    prisma.notification.findFirst.mockResolvedValue({
      id: 'n1',
      read_at: null,
    });
    await inbox.markRead('u1', 'n1');
    expect(prisma.notification.updateMany).toHaveBeenCalledWith({
      where: { id: 'n1', user_id: 'u1', read_at: null },
      data: { read_at: expect.any(Date) },
    });
  });

  it('read-all touches only the user unread entries', async () => {
    const prisma = prismaMock();
    prisma.notification.updateMany.mockResolvedValue({ count: 3 });
    await expect(
      new NotificationsInboxService(prisma as never).markAllRead('u1'),
    ).resolves.toEqual({ updated: 3, unread: 0 });
    expect(prisma.notification.updateMany.mock.calls[0][0].where).toEqual({
      user_id: 'u1',
      read_at: null,
    });
  });
});
