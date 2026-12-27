import { Processor, WorkerHost } from '@nestjs/bullmq';
import { workerOptions } from '../config/app-role';
import { Logger } from '@nestjs/common';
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
} from '../queue/queue.constants';

@Processor(QUEUE_NOTIFICATIONS, workerOptions())
export class NotificationsProcessor extends WorkerHost {
  private readonly logger = new Logger(NotificationsProcessor.name);

  constructor(private readonly notificationsService: NotificationsService) {
    super();
  }

  async process(job: Job): Promise<void> {
    this.logger.log(`Processing notification job: ${job.name} [id=${job.id}]`);

    switch (job.name) {
      case JOB_BOOKING_NEW: {
        const { instructorEmail, bookingId, studentName } = job.data;
        await this.notificationsService.notifyInstructorNewBooking(
          instructorEmail,
          bookingId,
          studentName,
        );
        break;
      }

      case JOB_BOOKING_CONFIRMED: {
        const { studentEmail, meetingLink, slotTime, studentPhone } = job.data;
        await this.notificationsService.notifyStudentBookingConfirmed(
          studentEmail,
          meetingLink,
          slotTime,
          studentPhone,
        );
        break;
      }

      case JOB_BOOKING_REMINDER_24H: {
        const { email, meetingLink, phone } = job.data;
        await this.notificationsService.notifySessionReminder(
          email,
          meetingLink,
          'in 24 hours',
          phone,
        );
        break;
      }

      case JOB_BOOKING_REMINDER_1H: {
        const { email, meetingLink, phone } = job.data;
        await this.notificationsService.notifySessionReminder(
          email,
          meetingLink,
          'in 1 hour',
          phone,
        );
        break;
      }

      case JOB_PAYMENT_RECEIVED: {
        const { email, amount, currency, itemTitle, phone } = job.data;
        await this.notificationsService.notifyPaymentReceived(
          email,
          amount,
          currency || 'ETB',
          itemTitle,
          phone,
        );
        break;
      }

      case JOB_PAYOUT_PROCESSED: {
        const { email, amount, currency, phone } = job.data;
        await this.notificationsService.notifyInstructorPayout(
          email,
          amount,
          currency || 'ETB',
          phone,
        );
        break;
      }

      case JOB_WELCOME: {
        const { email, name } = job.data;
        await this.notificationsService.sendWelcomeEmail(email, name || '');
        break;
      }

      case JOB_COURSE_PUBLISHED: {
        const { email, courseTitle } = job.data;
        await this.notificationsService.notifyCoursePublished(
          email,
          courseTitle,
        );
        break;
      }

      case JOB_BID_ACCEPTED: {
        const { email, requestTitle } = job.data;
        await this.notificationsService.notifyBidAccepted(email, requestTitle);
        break;
      }

      case JOB_BOOKING_REJECTED: {
        const { email, slotTime, reason, refunded } = job.data;
        await this.notificationsService.notifyBookingRejected(email, {
          slotTime,
          reason,
          refunded,
        });
        break;
      }

      case JOB_BOOKING_CANCELLED: {
        const { email, slotTime, audience, refunded } = job.data;
        await this.notificationsService.notifyBookingCancelled(email, {
          slotTime,
          audience,
          refunded,
        });
        break;
      }

      case JOB_EMAIL: {
        const { to, subject, html } = job.data;
        await this.notificationsService.sendEmail(to, subject, html);
        break;
      }

      case JOB_SMS: {
        const { phone, message } = job.data;
        await this.notificationsService.sendSms(phone, message);
        break;
      }

      default:
        this.logger.warn(
          `Unknown job type in notifications queue: ${job.name}`,
        );
    }
    // Errors propagate so BullMQ retries with the queue's backoff policy.
  }
}
