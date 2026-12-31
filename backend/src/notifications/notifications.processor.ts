import { Processor, WorkerHost } from '@nestjs/bullmq';
import { workerOptions } from '../config/app-role';
import { Logger, Optional } from '@nestjs/common';
import { Job } from 'bullmq';
import { NotificationsService } from './notifications.service';
import {
  QUEUE_NOTIFICATIONS,
  JOB_BOOKING_NEW,
  JOB_BOOKING_CONFIRMED,
  JOB_BOOKING_REMINDER_24H,
  JOB_BOOKING_REMINDER_1H,
  JOB_PAYMENT_RECEIVED,
  JOB_PAYOUT_PROCESSED,
  JOB_EMAIL,
  JOB_SMS,
  JOB_WELCOME,
  JOB_COURSE_PUBLISHED,
  JOB_BID_ACCEPTED,
  JOB_BOOKING_REJECTED,
  JOB_BOOKING_CANCELLED,
  JOB_NOTIFICATION_DIGEST,
  JOB_NOTIFY_EVENT,
} from '../queue/queue.constants';
import { isNotificationEvent } from './catalog';
import { NotificationDigestService } from './digest/notification-digest.service';

/**
 * Turns queued jobs into emails (and texts). Each job names an event in notifications/catalog,
 * so the email is written in the reader's language and skipped when they turned its category
 * off. Job data is the same as before, so jobs queued by an older release still run.
 */
/** Everything a notification job may carry; each job uses some of it. */
interface NotificationJobData {
  email?: string;
  instructorEmail?: string;
  studentEmail?: string;
  studentName?: string;
  studentPhone?: string;
  phone?: string;
  slotTime?: string;
  amount?: string | number;
  currency?: string;
  itemTitle?: string;
  name?: string;
  courseTitle?: string;
  requestTitle?: string;
  reason?: string;
  refunded?: boolean;
  audience?: 'student' | 'instructor';
  frequency?: 'daily' | 'weekly';
  /** JOB_NOTIFY_EVENT: a catalog event and its parameters */
  event?: string;
  params?: Record<string, unknown>;
  to?: string;
  subject?: string;
  html?: string;
  message?: string;
}

@Processor(QUEUE_NOTIFICATIONS, workerOptions())
export class NotificationsProcessor extends WorkerHost {
  private readonly logger = new Logger(NotificationsProcessor.name);

  constructor(
    private readonly notificationsService: NotificationsService,
    @Optional() private readonly digest?: NotificationDigestService,
  ) {
    super();
  }

  async process(job: Job<NotificationJobData>): Promise<void> {
    this.logger.log(`Processing notification job: ${job.name} [id=${job.id}]`);
    const n = this.notificationsService;
    const d: NotificationJobData = job.data ?? {};

    switch (job.name) {
      case JOB_BOOKING_NEW:
        await n.sendEvent(d.instructorEmail ?? '', 'booking_requested', {
          student: d.studentName,
        });
        break;

      case JOB_BOOKING_CONFIRMED:
        await n.sendEvent(
          d.studentEmail ?? '',
          'booking_confirmed',
          { slot: d.slotTime },
          { sms: { phone: d.studentPhone } },
        );
        break;

      case JOB_BOOKING_REMINDER_24H:
      case JOB_BOOKING_REMINDER_1H:
        await n.sendEvent(
          d.email ?? '',
          'session_reminder',
          { when: job.name === JOB_BOOKING_REMINDER_1H ? '1h' : '24h' },
          { sms: { phone: d.phone } },
        );
        break;

      case JOB_PAYMENT_RECEIVED:
        await n.sendEvent(
          d.email ?? '',
          'payment_received',
          {
            amount: String(d.amount ?? ''),
            currency: d.currency || 'ETB',
            item: d.itemTitle,
          },
          { sms: { phone: d.phone } },
        );
        break;

      case JOB_PAYOUT_PROCESSED:
        await n.sendEvent(
          d.email ?? '',
          'payout_processed',
          { amount: String(d.amount ?? ''), currency: d.currency || 'ETB' },
          { sms: { phone: d.phone } },
        );
        break;

      case JOB_WELCOME:
        await n.sendEvent(d.email ?? '', 'welcome', {
          name: d.name || undefined,
        });
        break;

      case JOB_COURSE_PUBLISHED:
        await n.sendEvent(d.email ?? '', 'course_published', {
          title: String(d.courseTitle ?? ''),
        });
        break;

      case JOB_BID_ACCEPTED:
        await n.sendEvent(d.email ?? '', 'bid_accepted', {
          request: d.requestTitle,
        });
        break;

      case JOB_BOOKING_REJECTED:
        await n.sendEvent(d.email ?? '', 'booking_rejected', {
          slot: d.slotTime,
          reason: d.reason,
          refunded: d.refunded,
        });
        break;

      case JOB_BOOKING_CANCELLED:
        if (d.audience === 'instructor') {
          await n.sendEvent(d.email ?? '', 'booking_cancelled_notice', {
            slot: d.slotTime,
          });
        } else {
          await n.sendEvent(d.email ?? '', 'booking_cancelled', {
            slot: d.slotTime,
            refunded: d.refunded,
          });
        }
        break;

      case JOB_NOTIFY_EVENT:
        if (d.event && isNotificationEvent(d.event)) {
          await n.sendEvent(d.email ?? '', d.event, (d.params ?? {}) as never);
        } else {
          this.logger.warn(`notify_event job ${job.id} names no known event`);
        }
        break;

      case JOB_NOTIFICATION_DIGEST:
        await this.digest?.run(d.frequency === 'weekly' ? 'weekly' : 'daily');
        break;

      case JOB_EMAIL:
        await n.sendEmail(d.to ?? '', d.subject ?? '', d.html ?? '');
        break;

      case JOB_SMS:
        await n.sendSms(d.phone ?? '', d.message ?? '');
        break;

      default:
        this.logger.warn(
          `Unknown job type in notifications queue: ${job.name}`,
        );
    }
    // Errors propagate so BullMQ retries with the queue's backoff policy.
  }
}
