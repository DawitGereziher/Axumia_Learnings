import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export const INBOX_PAGE_SIZE = 30;

export interface InboxEntry {
  /** Short machine name, e.g. booking_confirmed */
  type: string;
  title: string;
  body: string;
  /** Path inside the web app, e.g. /dashboard/bookings */
  link?: string | null;
}

const MAX_TITLE = 200;
const MAX_BODY = 2000;

/**
 * Keeps only a path inside our own app ("/dashboard/..."): a notification link must never send
 * someone to another site.
 */
export function safeInboxLink(link?: string | null): string | null {
  if (!link) return null;
  const trimmed = link.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return null;
  if (/[\s\\]/.test(trimmed)) return null;
  return trimmed.slice(0, 500);
}

/**
 * The in-app notifications inbox. Entries are written next to the matching email; push to phones
 * is not sent yet (it needs FCM credentials).
 */
@Injectable()
export class NotificationsInboxService {
  private readonly logger = new Logger(NotificationsInboxService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Adds an entry to one user's inbox. Never throws: a failure here must not undo the action. */
  async notify(
    userId: string | null | undefined,
    entry: InboxEntry,
  ): Promise<void> {
    if (!userId) return;
    try {
      await this.prisma.notification.create({
        data: {
          user_id: userId,
          type: entry.type.slice(0, 50),
          title: entry.title.slice(0, MAX_TITLE),
          body: entry.body.slice(0, MAX_BODY),
          link: safeInboxLink(entry.link),
        },
      });
    } catch (err) {
      this.logger.warn(
        `Could not write ${entry.type} inbox entry for ${userId}: ${(err as Error).message}`,
      );
    }
  }

  /** Same entry for several users (e.g. every admin). Never throws. */
  async notifyMany(userIds: string[], entry: InboxEntry): Promise<void> {
    const ids = [...new Set(userIds.filter(Boolean))];
    if (ids.length === 0) return;
    try {
      await this.prisma.notification.createMany({
        data: ids.map((user_id) => ({
          user_id,
          type: entry.type.slice(0, 50),
          title: entry.title.slice(0, MAX_TITLE),
          body: entry.body.slice(0, MAX_BODY),
          link: safeInboxLink(entry.link),
        })),
      });
    } catch (err) {
      this.logger.warn(
        `Could not write ${entry.type} inbox entries: ${(err as Error).message}`,
      );
    }
  }

  /** One page of the user's own inbox, newest first, with the unread count. */
  async list(userId: string, page?: number | string) {
    const current = Math.max(Math.floor(Number(page)) || 1, 1);
    const [data, total, unread] = await this.prisma.$transaction([
      this.prisma.notification.findMany({
        where: { user_id: userId },
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        skip: (current - 1) * INBOX_PAGE_SIZE,
        take: INBOX_PAGE_SIZE,
        select: {
          id: true,
          type: true,
          title: true,
          body: true,
          link: true,
          read_at: true,
          created_at: true,
        },
      }),
      this.prisma.notification.count({ where: { user_id: userId } }),
      this.prisma.notification.count({
        where: { user_id: userId, read_at: null },
      }),
    ]);
    return {
      data,
      total,
      unread,
      page: current,
      limit: INBOX_PAGE_SIZE,
      hasMore: current * INBOX_PAGE_SIZE < total,
    };
  }

  async unreadCount(userId: string) {
    const unread = await this.prisma.notification.count({
      where: { user_id: userId, read_at: null },
    });
    return { unread };
  }

  /** Marks one of the user's own entries read. Someone else's id answers 404, as a missing one. */
  async markRead(userId: string, id: string) {
    const entry = await this.prisma.notification.findFirst({
      where: { id, user_id: userId },
      select: { id: true, read_at: true },
    });
    if (!entry) throw new NotFoundException('Notification not found');
    if (!entry.read_at) {
      await this.prisma.notification.updateMany({
        where: { id, user_id: userId, read_at: null },
        data: { read_at: new Date() },
      });
    }
    return this.unreadCount(userId);
  }

  async markAllRead(userId: string) {
    const result = await this.prisma.notification.updateMany({
      where: { user_id: userId, read_at: null },
      data: { read_at: new Date() },
    });
    return { updated: result.count, unread: 0 };
  }
}
