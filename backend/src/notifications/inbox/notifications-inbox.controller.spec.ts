import 'reflect-metadata';
import { IS_PUBLIC_KEY } from '../../identity/identity.decorators';
import { NotificationsInboxController } from './notifications-inbox.controller';

describe('NotificationsInboxController', () => {
  const inbox = {
    list: jest.fn().mockResolvedValue({ data: [] }),
    unreadCount: jest.fn().mockResolvedValue({ unread: 0 }),
    markRead: jest.fn().mockResolvedValue({ unread: 0 }),
    markAllRead: jest.fn().mockResolvedValue({ updated: 0, unread: 0 }),
  };
  const controller = new NotificationsInboxController(inbox as never);

  it('always acts on the signed-in user', async () => {
    await controller.list('u1', '3');
    await controller.unreadCount('u1');
    await controller.markRead('u1', 'n1');
    await controller.markAllRead('u1');
    expect(inbox.list).toHaveBeenCalledWith('u1', '3', undefined);
    expect(inbox.unreadCount).toHaveBeenCalledWith('u1');
    expect(inbox.markRead).toHaveBeenCalledWith('u1', 'n1');
    expect(inbox.markAllRead).toHaveBeenCalledWith('u1');
  });

  it('is not public', () => {
    expect(
      Reflect.getMetadata(IS_PUBLIC_KEY, NotificationsInboxController),
    ).toBeUndefined();
    for (const name of ['list', 'unreadCount', 'markRead', 'markAllRead']) {
      const handler = (
        NotificationsInboxController.prototype as unknown as Record<
          string,
          object
        >
      )[name];
      expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler)).toBeUndefined();
    }
  });
});
