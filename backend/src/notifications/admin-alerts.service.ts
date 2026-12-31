import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { JOB_EMAIL, QUEUE_NOTIFICATIONS } from '../queue/queue.constants';
import { NotificationsInboxService } from './inbox/notifications-inbox.service';

export interface AdminAlert {
  /** Inbox type, e.g. admin_session_flag */
  type: string;
  title: string;
  /** Plain text; escaped for the email */
  body: string;
  /** Path inside the web app */
  link?: string;
  /**
   * Console area the alert belongs to (admin/admin-areas.ts). Admins limited to other areas
   * don't get it; full admins always do.
   */
  area?: 'support' | 'kyc' | 'finance' | 'content';
}

const EMAIL_PATTERN = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

/** ADMIN_ALERT_EMAIL as a list: comma-separated, trimmed, lower-cased, de-duplicated, valid only. */
export function parseAdminAlertEmails(
  raw: string | undefined | null,
): string[] {
  if (!raw) return [];
  const out = raw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => EMAIL_PATTERN.test(e));
  return [...new Set(out)];
}

function escapeHtml(text: string): string {
  return text.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ] as string,
  );
}

/**
 * Alerts for the people who run the platform (e.g. a tutoring session flagged by monitoring).
 *
 * Email: ADMIN_ALERT_EMAIL when set (comma-separated allowed); otherwise every active admin.
 * Inbox: always every active admin. Never throws: an alert must not break the action behind it.
 */
@Injectable()
export class AdminAlertsService {
  private readonly logger = new Logger(AdminAlertsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly inbox: NotificationsInboxService,
    @InjectQueue(QUEUE_NOTIFICATIONS) private readonly notifications: Queue,
  ) {}

  async alert(alert: AdminAlert): Promise<void> {
    let admins: { id: string; email: string }[] = [];
    try {
      admins = await this.prisma.user.findMany({
        where: {
          role: 'admin',
          status: 'active',
          deleted_at: null,
          ...(alert.area
            ? {
                OR: [
                  { admin_areas: { isEmpty: true } },
                  { admin_areas: { has: alert.area } },
                ],
              }
            : {}),
        },
        select: { id: true, email: true },
      });
    } catch (err) {
      this.logger.error(
        `Could not look up admins for "${alert.title}": ${(err as Error).message}`,
      );
    }

    await this.inbox.notifyMany(
      admins.map((a) => a.id),
      alert,
    );

    const configured = parseAdminAlertEmails(
      this.config.get<string>('ADMIN_ALERT_EMAIL'),
    );
    const recipients = configured.length
      ? configured
      : [...new Set(admins.map((a) => a.email.trim().toLowerCase()))];
    if (recipients.length === 0) {
      this.logger.warn(
        `[ADMIN ALERT] No admin to email (set ADMIN_ALERT_EMAIL): ${alert.title}`,
      );
      return;
    }

    const html = `<p>${escapeHtml(alert.body)}</p>${
      alert.link
        ? `<p>Open it in the admin area: <code>${escapeHtml(alert.link)}</code></p>`
        : ''
    }`;
    for (const to of recipients) {
      try {
        await this.notifications.add(JOB_EMAIL, {
          to,
          subject: `[Axumia admin] ${alert.title}`,
          html,
        });
      } catch (err) {
        this.logger.warn(
          `Could not queue admin alert email: ${(err as Error).message}`,
        );
      }
    }
  }
}
