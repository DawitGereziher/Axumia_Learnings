import {
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import {
  JOB_NOTIFY_EVENT,
  QUEUE_NOTIFICATIONS,
} from '../../queue/queue.constants';
import { PrismaService } from '../../prisma/prisma.service';
import {
  EVENT_CATEGORY,
  isNotificationEvent,
  localiseParams,
  renderNotification,
  type EventParams,
  type NotificationEvent,
} from '../catalog';
import { NotificationPreferencesService } from '../preferences/notification-preferences.service';
import { PushService } from '../push/push.service';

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
 * The in-app notifications inbox. Entries are written next to the matching email. An entry made
 * from a catalog event (notifyEvent) keeps its parameters, so the inbox shows it in the reader's
 * current language, and it is also pushed to their phones unless they turned that category off.
 */
@Injectable()
export class NotificationsInboxService {
  private readonly logger = new Logger(NotificationsInboxService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly preferences?: NotificationPreferencesService,
    @Optional() private readonly push?: PushService,
    @Optional()
    @InjectQueue(QUEUE_NOTIFICATIONS)
    private readonly queue?: Queue,
  ) {}

  /**
   * The inbox entry and push of notifyEvent, plus the same event by email (queued, so it is
   * retried and written in the reader's language). Never throws.
   */
  async notifyEventAndEmail<E extends NotificationEvent>(
    userId: string | null | undefined,
    event: E,
    params: EventParams[E],
    link?: string | null,
  ): Promise<void> {
    if (!userId) return;
    await this.notifyEvent(userId, event, params, link);
    try {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { email: true },
      });
      if (user?.email && this.queue) {
        await this.queue.add(JOB_NOTIFY_EVENT, {
          email: user.email,
          event,
          params,
        });
      }
    } catch (err) {
      this.logger.warn(
        `Could not queue the ${event} email for ${userId}: ${(err as Error).message}`,
      );
    }
  }

  /**
   * Adds a catalog event to the user's inbox and pushes it to their devices. The stored title
   * and body are English (for admin tools and old clients); `params` lets the inbox render it
   * again in the reader's language. Never throws.
   */
  async notifyEvent<E extends NotificationEvent>(
    userId: string | null | undefined,
    event: E,
    params: EventParams[E],
    link?: string | null,
  ): Promise<void> {
    if (!userId) return;
    const english = renderNotification(event, params, 'en');
    try {
      await this.prisma.notification.create({
        data: {
          user_id: userId,
          type: event,
          title: english.title.slice(0, MAX_TITLE),
          body: english.body.slice(0, MAX_BODY),
          link: safeInboxLink(link),
          params: params as unknown as Prisma.InputJsonValue,
        },
      });
    } catch (err) {
      this.logger.warn(
        `Could not write ${event} inbox entry for ${userId}: ${(err as Error).message}`,
      );
    }
    await this.pushEvent(userId, event, params, link);
  }

  private async pushEvent<E extends NotificationEvent>(
    userId: string,
    event: E,
    params: EventParams[E],
    link?: string | null,
  ): Promise<void> {
    if (!this.push?.enabled) return;
    try {
      if (
        this.preferences &&
        !(await this.preferences.allowsPush(userId, EVENT_CATEGORY[event]))
      ) {
        return;
      }
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { locale: true, time_zone: true },
      });
      const message = renderNotification(
        event,
        localiseParams(params, user?.locale, user?.time_zone),
        user?.locale,
      );
      await this.push.sendToUser(userId, {
        type: event,
        title: message.title,
        body: message.body,
        link: safeInboxLink(link),
      });
    } catch (err) {
      this.logger.warn(
        `Could not push ${event} to ${userId}: ${(err as Error).message}`,
      );
    }
  }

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
  async list(userId: string, page?: number | string, locale?: string | null) {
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
          params: true,
          read_at: true,
          created_at: true,
        },
      }),
      this.prisma.notification.count({ where: { user_id: userId } }),
      this.prisma.notification.count({
        where: { user_id: userId, read_at: null },
      }),
    ]);
    const reader = await this.prisma.user
      ?.findUnique({
        where: { id: userId },
        select: { locale: true, time_zone: true },
      })
      .catch(() => null);
    return {
      data: data.map(({ params, ...entry }) =>
        localiseEntry(
          entry,
          params,
          locale ?? reader?.locale,
          reader?.time_zone,
        ),
      ),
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

/** Shows a catalog entry in the reader's language; any other entry as it was written. */
export function localiseEntry<
  T extends { type: string; title: string; body: string },
>(
  entry: T,
  params: unknown,
  locale?: string | null,
  timeZone?: string | null,
): T {
  if (
    !params ||
    typeof params !== 'object' ||
    !isNotificationEvent(entry.type)
  ) {
    return entry;
  }
  try {
    const message = renderNotification(
      entry.type,
      localiseParams(
        params as EventParams[typeof entry.type],
        locale,
        timeZone,
      ),
      locale,
    );
    return { ...entry, title: message.title, body: message.body };
  } catch {
    return entry;
  }
}
