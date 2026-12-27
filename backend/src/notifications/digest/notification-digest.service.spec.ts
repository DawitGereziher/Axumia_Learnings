import { NotificationDigestService } from './notification-digest.service';

describe('NotificationDigestService (part 8)', () => {
  function setup(unread: number) {
    const prisma = {
      notificationSetting: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([
            {
              user_id: 'u1',
              last_digest_at: null,
              user: {
                email: 'a@x.io',
                locale: 'am',
                time_zone: null,
                status: 'active',
              },
            },
            {
              user_id: 'u2',
              last_digest_at: null,
              user: {
                email: 'b@x.io',
                locale: null,
                time_zone: null,
                status: 'suspended',
              },
            },
          ])
          .mockResolvedValue([]),
        update: jest.fn().mockResolvedValue({}),
      },
      notification: {
        count: jest.fn().mockResolvedValue(unread),
        findMany: jest.fn().mockResolvedValue(
          unread
            ? [
                {
                  type: 'course_published',
                  title: 'Your course is live',
                  body: 'x',
                  params: { title: 'Go' },
                },
              ]
            : [],
        ),
      },
    };
    const notifications = {
      sendDigest: jest.fn().mockResolvedValue(undefined),
    };
    const svc = new NotificationDigestService(
      prisma as never,
      notifications as never,
      {} as never,
    );
    return { svc, prisma, notifications };
  }

  it('sends active people a digest in their language, and skips others', async () => {
    const { svc, notifications, prisma } = setup(3);
    expect(await svc.run('daily')).toBe(1);
    const [to, locale, digest] = notifications.sendDigest.mock.calls[0] as [
      string,
      string,
      { items: Array<{ title: string }> },
    ];
    expect(to).toBe('a@x.io');
    expect(locale).toBe('am');
    expect(digest.items[0].title).toMatch(/[\u1200-\u137F]/);
    expect(prisma.notificationSetting.update).toHaveBeenCalledTimes(1);
  });

  it('sends nothing when nothing is unread', async () => {
    const { svc, notifications } = setup(0);
    expect(await svc.run('weekly')).toBe(0);
    expect(notifications.sendDigest).not.toHaveBeenCalled();
  });
});
