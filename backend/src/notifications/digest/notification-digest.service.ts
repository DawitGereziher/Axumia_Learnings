import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { PrismaService } from '../../prisma/prisma.service';
import {
  JOB_NOTIFICATION_DIGEST,
  QUEUE_NOTIFICATIONS,
} from '../../queue/queue.constants';
import { layoutStrings } from '../catalog';
import { localiseEntry } from '../inbox/notifications-inbox.service';
import { NotificationsService } from '../notifications.service';

const BATCH = 200;
const MAX_ITEMS = 10;
const PERIOD_MS = { daily: 24 * 3600_000, weekly: 7 * 24 * 3600_000 } as const;

/**
 * A daily or weekly email listing unread notifications, for people who chose one in their
 * notification settings (platform checklist part 8). It is how someone who turned off the
 * single emails still hears about what waits for them. Nothing is sent when nothing is unread.
 * Runs at 08:00 Addis Ababa time; the weekly one on Mondays.
 */
@Injectable()
export class NotificationDigestService implements OnApplicationBootstrap {
  private readonly logger = new Logger(NotificationDigestService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    @InjectQueue(QUEUE_NOTIFICATIONS) private readonly queue: Queue,
  ) {}

  async onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return;
    const keep = {
      removeOnComplete: { count: 20 },
      removeOnFail: { count: 50 },
    };
    try {
      await this.queue.upsertJobScheduler(
        'notifications-daily-digest',
        { pattern: '0 8 * * *', tz: 'Africa/Addis_Ababa' },
        {
          name: JOB_NOTIFICATION_DIGEST,
          data: { frequency: 'daily' },
          opts: keep,
        },
      );
      await this.queue.upsertJobScheduler(
        'notifications-weekly-digest',
        { pattern: '0 8 * * 1', tz: 'Africa/Addis_Ababa' },
        {
          name: JOB_NOTIFICATION_DIGEST,
          data: { frequency: 'weekly' },
          opts: keep,
        },
      );
    } catch (err) {
      this.logger.warn(
        `Could not schedule notification digests (is Redis up?): ${(err as Error).message}`,
      );
    }
  }

  /** Sends every digest due for this frequency. Returns how many emails went out. */
  async run(frequency: 'daily' | 'weekly', now = new Date()): Promise<number> {
    let sent = 0;
    let cursor: string | undefined;
    for (;;) {
      const settings = await this.prisma.notificationSetting.findMany({
        where: { digest: frequency },
        orderBy: { user_id: 'asc' },
        take: BATCH,
        ...(cursor ? { skip: 1, cursor: { user_id: cursor } } : {}),
        select: {
          user_id: true,
          last_digest_at: true,
          user: {
            select: {
              email: true,
              locale: true,
              time_zone: true,
              status: true,
            },
          },
        },
      });
      if (settings.length === 0) break;
      cursor = settings[settings.length - 1].user_id;
      for (const s of settings) {
        if (s.user.status !== 'active') continue;
        const since =
          s.last_digest_at ?? new Date(now.getTime() - PERIOD_MS[frequency]);
        try {
          if (await this.sendOne(s.user_id, s.user, since)) sent++;
          await this.prisma.notificationSetting.update({
            where: { user_id: s.user_id },
            data: { last_digest_at: now },
          });
        } catch (err) {
          this.logger.warn(
            `Digest for ${s.user_id} failed: ${(err as Error).message}`,
          );
        }
      }
      if (settings.length < BATCH) break;
    }
    this.logger.log(`Sent ${sent} ${frequency} notification digests`);
    return sent;
  }

  private async sendOne(
    userId: string,
    user: { email: string; locale: string | null; time_zone: string | null },
    since: Date,
  ): Promise<boolean> {
    const where = { user_id: userId, read_at: null, created_at: { gt: since } };
    const [count, entries] = await Promise.all([
      this.prisma.notification.count({ where }),
      this.prisma.notification.findMany({
        where,
        orderBy: { created_at: 'desc' },
        take: MAX_ITEMS,
        select: { type: true, title: true, body: true, params: true },
      }),
    ]);
    if (count === 0) return false;
    const layout = layoutStrings(user.locale);
    const items = entries.map(({ params, ...e }) =>
      localiseEntry(e, params, user.locale, user.time_zone),
    );
    await this.notifications.sendDigest(user.email, user.locale, {
      subject: layout.digestSubject(count),
      title: layout.digestTitle,
      intro: layout.digestIntro(count),
      open: layout.digestOpen,
      items,
    });
    return true;
  }
}
