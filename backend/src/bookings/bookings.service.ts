import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { MonitorService } from '../session-monitoring/monitor/monitor.service';
import { PaymentsService } from '../payments/payments.service';
import { SettlementService } from '../finance/settlement/settlement.service';
import { BookingStatus, TransactionStatus } from '../common/enums';
import { Prisma } from '@prisma/client';
import { PUBLIC_INSTRUCTOR_SELECT } from '../common/privacy/public-selects';
import { CreateSlotDto } from './dto/booking.dto';
import {
  SESSION_TYPES,
  SessionType,
  isSessionType,
  sessionPrice,
} from './session-pricing';
import {
  detectPlatform,
  extractZoomMeetingId,
  extractGoogleMeetCode,
} from '../session-monitoring/oauth/oauth.service';
import {
  QUEUE_NOTIFICATIONS,
  JOB_BOOKING_CONFIRMED,
  JOB_BOOKING_REMINDER_24H,
  JOB_BOOKING_REMINDER_1H,
  JOB_BOOKING_REJECTED,
  JOB_BOOKING_CANCELLED,
} from '../queue/queue.constants';
import { GamificationService } from '../gamification/gamification.service';
import { sessionInvite } from './calendar-invite';
import { NotificationsInboxService } from '../notifications/inbox/notifications-inbox.service';

/** Fixed ids, so a reminder can be removed when the booking is cancelled. */
/** Times a student may move one session, and how close to a confirmed start they still can. */
export const MAX_RESCHEDULES = 2;
export const RESCHEDULE_CUTOFF_HOURS = 24;

export function reminderJobId(bookingId: string, when: '24h' | '1h') {
  return `booking-reminder-${when}-${bookingId}`;
}

const ZOOM_MEET_PATTERN =
  /^https:\/\/([a-zA-Z0-9-]+\.)?(zoom\.us\/(j|my)\/|meet\.google\.com\/|teams\.microsoft\.com\/)/;

@Injectable()
export class BookingsService {
  private readonly logger = new Logger(BookingsService.name);

  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
    private monitorService: MonitorService,
    private payments: PaymentsService,
    private settlement: SettlementService,
    @InjectQueue(QUEUE_NOTIFICATIONS) private notificationsQueue: Queue,
    private gamification: GamificationService,
    @Optional() private inbox?: NotificationsInboxService,
  ) {}

  // ── Slot management ──────────────────────────────────────────────────────────

  async createSlot(instructorUserId: string, dto: CreateSlotDto) {
    const profile = await this.prisma.instructorProfile.findUnique({
      where: { user_id: instructorUserId },
    });
    if (!profile || !profile.is_active)
      throw new ForbiddenException('Instructor not active');
    // Only instructors whose identity check was approved may sell sessions.
    if (profile.kyc_status !== 'approved') {
      throw new ForbiddenException(
        'Your identity check must be approved before you can offer sessions',
      );
    }

    const starts = new Date(dto.starts_at);
    const ends = new Date(dto.ends_at);
    if (isNaN(starts.getTime()) || isNaN(ends.getTime())) {
      throw new BadRequestException(
        'Invalid date format for starts_at or ends_at',
      );
    }
    if (ends <= starts) {
      throw new BadRequestException('ends_at must be after starts_at');
    }
    if (starts <= new Date()) {
      throw new BadRequestException('Slot must be in the future');
    }
    if (ends.getTime() - starts.getTime() > 8 * 3_600_000) {
      throw new BadRequestException('A slot can be at most 8 hours long');
    }

    const type: SessionType = dto.session_type ?? '1-on-1';
    const seatLimit = SESSION_TYPES[type].maxParticipants;
    const seats = Math.min(dto.max_participants ?? seatLimit, seatLimit);

    return this.prisma.availabilitySlot.create({
      data: {
        instructor_id: profile.id,
        starts_at: starts,
        ends_at: ends,
        session_type: type,
        max_participants: seats,
      },
    });
  }

  /** Open future slots of an instructor, with the price one student pays. */
  async getInstructorSlots(instructorProfileId: string) {
    const profile = await this.prisma.instructorProfile.findUnique({
      where: { id: instructorProfileId },
      select: { hourly_rate: true },
    });
    if (!profile) return [];
    const slots = await this.prisma.availabilitySlot.findMany({
      where: {
        instructor_id: instructorProfileId,
        is_booked: false,
        starts_at: { gt: new Date() },
      },
      orderBy: { starts_at: 'asc' },
    });
    return slots.map((slot) => this.withPrice(slot, profile.hourly_rate));
  }

  /** The instructor's own upcoming slots, booked or not, with their bookings. */
  async getMySlots(instructorUserId: string) {
    const profile = await this.prisma.instructorProfile.findUnique({
      where: { user_id: instructorUserId },
      select: { id: true, hourly_rate: true },
    });
    if (!profile) return [];
    const slots = await this.prisma.availabilitySlot.findMany({
      where: {
        instructor_id: profile.id,
        ends_at: { gt: new Date(Date.now() - 24 * 3_600_000) },
      },
      orderBy: { starts_at: 'asc' },
      include: {
        bookings: {
          where: { status: { notIn: [BookingStatus.CANCELLED] } },
          select: { id: true, status: true, student_id: true },
        },
      },
    });
    return slots.map((slot) => ({
      ...this.withPrice(slot, profile.hourly_rate),
      booking: slot.bookings[0] ?? null,
    }));
  }

  /** Instructor: remove a slot nobody has booked. */
  async deleteSlot(slotId: string, instructorUserId: string) {
    const slot = await this.prisma.availabilitySlot.findUnique({
      where: { id: slotId },
      include: { instructor: { select: { user_id: true } } },
    });
    if (!slot) throw new NotFoundException('Slot not found');
    if (slot.instructor.user_id !== instructorUserId) {
      throw new ForbiddenException('Not your slot');
    }
    const bookings = await this.prisma.booking.count({
      where: { slot_id: slotId },
    });
    if (bookings > 0 || slot.current_participants > 0) {
      throw new BadRequestException(
        'This slot has bookings. Reject or cancel them instead of deleting it.',
      );
    }
    await this.prisma.availabilitySlot.delete({ where: { id: slotId } });
    return { message: 'Slot deleted' };
  }

  private withPrice<
    T extends { starts_at: Date; ends_at: Date; session_type: string },
  >(slot: T, hourlyRate: unknown) {
    const type = isSessionType(slot.session_type)
      ? slot.session_type
      : '1-on-1';
    return {
      ...slot,
      price: sessionPrice(
        Number(hourlyRate ?? 0),
        slot.starts_at,
        slot.ends_at,
        type,
      ),
    };
  }

  // ── Student: Request a booking + immediately initiate payment ─────────────────

  /**
   * requestBooking — creates booking in status 'awaiting_payment' and
   * atomically initiates Chapa checkout. The booking only becomes 'pending'
   * (notifying the instructor) when the Chapa webhook fires.
   * This prevents ghost bookings from students who never pay.
   */
  async requestBooking(
    studentId: string,
    slotId: string,
    sessionType: string = '1-on-1',
    notes?: string,
    userEmail?: string,
    userName?: string,
  ): Promise<{ booking: any; checkoutUrl: string; txRef: string }> {
    const slot = await this.prisma.availabilitySlot.findUnique({
      where: { id: slotId },
      include: { instructor: true },
    });
    if (!slot) throw new NotFoundException('Slot not found');

    // Prevent self-booking
    if (slot.instructor.user_id === studentId) {
      throw new ForbiddenException('You cannot book your own slot');
    }

    if (slot.starts_at <= new Date()) {
      throw new BadRequestException('This slot has already started');
    }
    if (
      slot.instructor.kyc_status !== 'approved' ||
      !slot.instructor.is_active
    ) {
      throw new BadRequestException('This instructor is not taking bookings');
    }

    // The slot decides the session type and the price; what the student sends is ignored.
    void sessionType;
    const type: SessionType = isSessionType(slot.session_type)
      ? slot.session_type
      : '1-on-1';
    const maxCap = Math.max(slot.max_participants || 1, 1);
    const pricePaid = sessionPrice(
      Number(slot.instructor?.hourly_rate || 500),
      slot.starts_at,
      slot.ends_at,
      type,
    );

    // Atomically reserve slot and create booking — safe against concurrency race conditions
    const booking = await this.prisma.$transaction(async (tx) => {
      const reserved = await tx.availabilitySlot.updateMany({
        where: {
          id: slotId,
          is_booked: false,
          current_participants: { lt: maxCap },
        },
        data: {
          current_participants: { increment: 1 },
        },
      });

      if (reserved.count === 0) {
        throw new BadRequestException(
          'Slot is fully booked or no longer available',
        );
      }

      // Check if slot has reached max capacity now
      const freshSlot = await tx.availabilitySlot.findUnique({
        where: { id: slotId },
      });
      if (
        freshSlot &&
        freshSlot.current_participants >= freshSlot.max_participants
      ) {
        await tx.availabilitySlot.update({
          where: { id: slotId },
          data: { is_booked: true },
        });
      }

      return tx.booking.create({
        data: {
          student_id: studentId,
          instructor_id: slot.instructor_id,
          slot_id: slotId,
          session_type: type,
          price_paid: pricePaid,
          status: 'awaiting_payment', // ← only becomes 'pending' after payment confirmation
          notes: notes || null,
        },
      });
    });

    // Immediately initiate payment — student must pay to confirm reservation
    const student = await this.prisma.user.findUnique({
      where: { id: studentId },
    });
    const email = userEmail || student?.email || '';
    const name =
      userName ||
      `${student?.first_name || ''} ${student?.last_name || ''}`.trim() ||
      'Student';

    const { checkoutUrl, txRef } = await this.payments.initiateBookingPayment(
      studentId,
      booking.id,
      email,
      name,
    );

    return { booking, checkoutUrl, txRef };
  }

  // ── Booking lifecycle ─────────────────────────────────────────────────────────

  /** Instructor: confirm booking and add meeting link */
  async confirmBooking(
    bookingId: string,
    instructorUserId: string,
    meetingLink: string,
  ) {
    if (!ZOOM_MEET_PATTERN.test(meetingLink)) {
      throw new BadRequestException(
        'Meeting link must be a valid Zoom, Google Meet, or Microsoft Teams URL',
      );
    }
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: { instructor: true, student: true, slot: true },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.instructor.user_id !== instructorUserId)
      throw new ForbiddenException();
    if (booking.status !== 'pending') {
      throw new BadRequestException(
        `Cannot confirm a booking in status '${booking.status}'`,
      );
    }

    const platform = detectPlatform(meetingLink);
    // Teams links are accepted but not monitored, so no meeting id is parsed for them.
    const platformMeetingId =
      platform === 'zoom'
        ? extractZoomMeetingId(meetingLink)
        : platform === 'google'
          ? extractGoogleMeetCode(meetingLink)
          : null;

    const updated = await this.prisma.booking.update({
      where: { id: bookingId },
      data: {
        meeting_link: meetingLink,
        status: 'confirmed',
        platform: platform ?? undefined,
        platform_meeting_id: platformMeetingId ?? undefined,
      },
    });

    // ISO, so each email shows it in the reader's own time zone and language
    const slotTime = booking.slot?.starts_at
      ? new Date(booking.slot.starts_at).toISOString()
      : undefined;

    try {
      await this.notificationsQueue.add(JOB_BOOKING_CONFIRMED, {
        studentEmail: booking.student.email,
        meetingLink,
        slotTime,
        studentPhone: (booking.student as any).phone || undefined,
      });

      if (booking.slot?.starts_at) {
        const sessionTime = new Date(booking.slot.starts_at).getTime();
        const now = Date.now();
        const delay24h = sessionTime - 24 * 60 * 60 * 1000 - now;
        if (delay24h > 0) {
          await this.notificationsQueue.add(
            JOB_BOOKING_REMINDER_24H,
            {
              email: booking.student.email,
              meetingLink,
              phone: (booking.student as any).phone,
            },
            { delay: delay24h, jobId: reminderJobId(bookingId, '24h') },
          );
        }
        const delay1h = sessionTime - 60 * 60 * 1000 - now;
        if (delay1h > 0) {
          await this.notificationsQueue.add(
            JOB_BOOKING_REMINDER_1H,
            {
              email: booking.student.email,
              meetingLink,
              phone: (booking.student as any).phone,
            },
            { delay: delay1h, jobId: reminderJobId(bookingId, '1h') },
          );
        }
      }
    } catch {
      await this.notifications
        .sendEvent(booking.student.email, 'booking_confirmed', {
          slot: booking.slot?.starts_at?.toISOString(),
        })
        .catch((err: Error) =>
          this.logger.warn(
            `Booking ${bookingId} confirmed but the email failed: ${err.message}`,
          ),
        );
    }

    await this.inbox?.notifyEvent(
      booking.student_id,
      'booking_confirmed',
      { slot: booking.slot?.starts_at?.toISOString() },
      '/my-courses',
    );

    // The student earns XP for a session once the instructor confirms it.
    await this.gamification.awardFromServer(booking.student_id, {
      reason: 'session_booked',
      metadata: { booking_id: bookingId },
    });

    return updated;
  }

  /** Instructor: reject a booking request (refund triggered) */
  async rejectBooking(
    bookingId: string,
    instructorUserId: string,
    reason?: string,
  ) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        instructor: true,
        slot: true,
        student: { select: { email: true } },
      },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.instructor.user_id !== instructorUserId)
      throw new ForbiddenException();
    if (!['pending'].includes(booking.status)) {
      throw new BadRequestException(
        `Cannot reject a booking in status '${booking.status}'`,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      const moved = await tx.booking.updateMany({
        where: { id: bookingId, status: BookingStatus.PENDING },
        data: {
          status: BookingStatus.CANCELLED,
          notes: reason ? `Rejected: ${reason}` : booking.notes,
        },
      });
      if (moved.count === 0) {
        throw new BadRequestException('This booking has already changed');
      }
      await this.releaseSlot(tx, booking.slot_id);
    });
    await this.removeReminders(bookingId);
    const refund = await this.refundBookingPayment(
      bookingId,
      instructorUserId,
      `Instructor rejected the booking${reason ? `: ${reason}` : ''}`,
    );
    await this.queueEmail(JOB_BOOKING_REJECTED, {
      email: booking.student?.email,
      bookingId,
      slotTime: booking.slot?.starts_at?.toISOString(),
      reason: reason || undefined,
      refunded: Boolean(refund),
    });
    await this.inbox?.notifyEvent(
      booking.student_id,
      'booking_rejected',
      {
        slot: booking.slot?.starts_at?.toISOString(),
        reason: reason || undefined,
        refunded: Boolean(refund),
      },
      '/my-courses',
    );
    return {
      message: refund
        ? 'Booking rejected. The payment is being refunded.'
        : 'Booking rejected.',
      refund,
    };
  }

  /** Student: cancel a booking (pre-confirmation only) */
  async cancelBooking(bookingId: string, studentId: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        slot: true,
        student: { select: { email: true } },
        instructor: {
          select: { user_id: true, user: { select: { email: true } } },
        },
      },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.student_id !== studentId)
      throw new ForbiddenException('Not your booking');
    if (!['awaiting_payment', 'pending'].includes(booking.status)) {
      throw new BadRequestException(
        `Cannot cancel a booking in status '${booking.status}'. Contact support for confirmed bookings.`,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      const moved = await tx.booking.updateMany({
        where: {
          id: bookingId,
          status: {
            in: [BookingStatus.AWAITING_PAYMENT, BookingStatus.PENDING],
          },
        },
        data: { status: BookingStatus.CANCELLED },
      });
      if (moved.count === 0) {
        throw new BadRequestException('This booking has already changed');
      }
      await this.releaseSlot(tx, booking.slot_id);
    });
    await this.removeReminders(bookingId);
    const refund =
      booking.status === BookingStatus.PENDING
        ? await this.refundBookingPayment(
            bookingId,
            studentId,
            'Student cancelled before the instructor confirmed',
          )
        : null;

    // The student gets a confirmation; the instructor hears of it once the request had reached them.
    const slotTime = booking.slot?.starts_at?.toISOString();
    await this.queueEmail(JOB_BOOKING_CANCELLED, {
      email: booking.student?.email,
      bookingId,
      slotTime,
      audience: 'student',
      refunded: Boolean(refund),
    });
    await this.inbox?.notifyEvent(
      booking.student_id,
      'booking_cancelled',
      { slot: slotTime, refunded: Boolean(refund) },
      '/my-courses',
    );
    if (booking.status === BookingStatus.PENDING) {
      await this.queueEmail(JOB_BOOKING_CANCELLED, {
        email: booking.instructor?.user?.email,
        bookingId,
        slotTime,
        audience: 'instructor',
      });
      await this.inbox?.notifyEvent(
        booking.instructor?.user_id,
        'booking_cancelled_notice',
        { slot: slotTime },
        '/instructor/bookings',
      );
    }

    return {
      message: refund
        ? 'Booking cancelled. The payment is being refunded.'
        : 'Booking cancelled.',
      refund,
    };
  }

  // ── Moving a session (part 24) ─────────────────────────────────────────────

  /**
   * The student moves their session to another free slot of the same instructor, of the same
   * kind and price. A confirmed session moves only until RESCHEDULE_CUTOFF_HOURS before it
   * starts, and goes back to the instructor to confirm the new time.
   */
  async rescheduleBooking(
    bookingId: string,
    studentId: string,
    newSlotId: string,
  ) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        slot: true,
        student: { select: { first_name: true, last_name: true } },
        instructor: {
          select: {
            user_id: true,
            hourly_rate: true,
            user: { select: { email: true } },
          },
        },
      },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.student_id !== studentId)
      throw new ForbiddenException('Not your booking');
    if (
      ![BookingStatus.PENDING, BookingStatus.CONFIRMED].includes(
        booking.status as BookingStatus,
      )
    ) {
      throw new BadRequestException(
        `A session in status '${booking.status}' can't be moved`,
      );
    }
    if (booking.reschedule_count >= MAX_RESCHEDULES) {
      throw new BadRequestException(
        `This session has already been moved ${MAX_RESCHEDULES} times. Cancel it or contact support.`,
      );
    }
    const now = Date.now();
    if (
      booking.status === BookingStatus.CONFIRMED &&
      booking.slot.starts_at.getTime() - now <
        RESCHEDULE_CUTOFF_HOURS * 3_600_000
    ) {
      throw new BadRequestException(
        `A confirmed session can be moved up to ${RESCHEDULE_CUTOFF_HOURS} hours before it starts`,
      );
    }
    if (newSlotId === booking.slot_id)
      throw new BadRequestException('Pick a different time');

    const next = await this.prisma.availabilitySlot.findUnique({
      where: { id: newSlotId },
    });
    if (!next || next.instructor_id !== booking.instructor_id) {
      throw new BadRequestException(
        "That time isn't one of this instructor's slots",
      );
    }
    if (next.starts_at.getTime() <= now)
      throw new BadRequestException('That time has already started');
    const type = isSessionType(next.session_type)
      ? next.session_type
      : '1-on-1';
    const price = sessionPrice(
      Number(booking.instructor.hourly_rate || 500),
      next.starts_at,
      next.ends_at,
      type,
    );
    if (
      type !== booking.session_type ||
      Number(price) !== Number(booking.price_paid ?? price)
    ) {
      throw new BadRequestException(
        'Pick a time of the same length and kind, so the price stays the same',
      );
    }

    const maxCap = Math.max(next.max_participants || 1, 1);
    await this.prisma.$transaction(async (tx) => {
      const reserved = await tx.availabilitySlot.updateMany({
        where: {
          id: newSlotId,
          is_booked: false,
          current_participants: { lt: maxCap },
        },
        data: { current_participants: { increment: 1 } },
      });
      if (reserved.count === 0)
        throw new BadRequestException('That time was just taken');
      const fresh = await tx.availabilitySlot.findUnique({
        where: { id: newSlotId },
      });
      if (fresh && fresh.current_participants >= fresh.max_participants) {
        await tx.availabilitySlot.update({
          where: { id: newSlotId },
          data: { is_booked: true },
        });
      }
      const moved = await tx.booking.updateMany({
        where: {
          id: bookingId,
          status: booking.status,
          slot_id: booking.slot_id,
        },
        data: {
          slot_id: newSlotId,
          status: BookingStatus.PENDING,
          meeting_link: null,
          platform: null,
          platform_meeting_id: null,
          reschedule_count: { increment: 1 },
        },
      });
      if (moved.count === 0)
        throw new BadRequestException('This booking has already changed');
      await this.releaseSlot(tx, booking.slot_id);
    });
    // Reminders were for the old time; they are queued again when the instructor confirms
    await this.removeReminders(bookingId);

    const from = booking.slot.starts_at.toISOString();
    const to = next.starts_at.toISOString();
    const student =
      [booking.student?.first_name, booking.student?.last_name]
        .filter(Boolean)
        .join(' ') || undefined;
    await this.inbox
      ?.notifyEventAndEmail(
        booking.instructor.user_id,
        'booking_rescheduled',
        { slot: to, from_slot: from, ...(student ? { student } : {}) },
        '/instructor/bookings',
      )
      .catch(() => undefined);
    return {
      message: 'The session moved. The instructor will confirm the new time.',
      booking_id: bookingId,
      starts_at: next.starts_at,
      ends_at: next.ends_at,
      status: BookingStatus.PENDING,
    };
  }

  /** The session as a calendar file, for its student or instructor. */
  async calendarFile(bookingId: string, userId: string): Promise<string> {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        slot: true,
        student: { select: { first_name: true, last_name: true } },
        instructor: {
          select: {
            user_id: true,
            user: { select: { first_name: true, last_name: true } },
          },
        },
      },
    });
    if (
      !booking ||
      (booking.student_id !== userId && booking.instructor.user_id !== userId)
    ) {
      throw new NotFoundException('Booking not found');
    }
    const forStudent = booking.student_id === userId;
    const other = forStudent ? booking.instructor.user : booking.student;
    const otherName =
      [other?.first_name, other?.last_name].filter(Boolean).join(' ') ||
      (forStudent ? 'your instructor' : 'your student');
    const confirmed = booking.status === BookingStatus.CONFIRMED;
    return sessionInvite({
      bookingId,
      startsAt: booking.slot.starts_at,
      endsAt: booking.slot.ends_at,
      title: `Axumia session with ${otherName}`,
      description:
        confirmed && booking.meeting_link
          ? `Join: ${booking.meeting_link}`
          : 'The instructor adds the meeting link when they confirm. Open Axumia for the latest.',
      url: confirmed ? booking.meeting_link : null,
      cancelled: booking.status === BookingStatus.CANCELLED,
      sequence: booking.reschedule_count,
    });
  }

  /** Admin/cron: complete booking after session time passes, gates payout */
  async completeBooking(bookingId: string, _adminOrSystemCall = false) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.status !== 'confirmed') {
      throw new BadRequestException(
        `Booking must be 'confirmed' to complete. Current: '${booking.status}'`,
      );
    }

    const { blocked, reason } =
      await this.monitorService.gatePayoutRelease(bookingId);
    const updated = await this.prisma.booking.update({
      where: { id: bookingId },
      data: { status: BookingStatus.COMPLETED },
    });
    const flag = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      select: { session_flag: true },
    });
    // Earnings become withdrawable after the hold window, or after an admin clears the flag.
    await this.settlement.onBookingCompleted(bookingId, {
      blocked,
      flag: reason ?? flag?.session_flag ?? null,
    });

    return { ...updated, payoutBlocked: blocked };
  }

  /**
   * Admin: someone missed a confirmed session. An instructor no-show refunds the student in
   * full; a student no-show pays the instructor as if the session had taken place.
   */
  async markNoShow(
    bookingId: string,
    adminUserId: string,
    who: 'instructor' | 'student' = 'instructor',
  ) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.status !== BookingStatus.CONFIRMED) {
      throw new BadRequestException(
        `Only a confirmed booking can be marked as a no-show. Current: '${booking.status}'`,
      );
    }
    const moved = await this.prisma.booking.updateMany({
      where: { id: bookingId, status: BookingStatus.CONFIRMED },
      data: {
        status: BookingStatus.NO_SHOW,
        notes: `${booking.notes ? `${booking.notes}\n` : ''}No-show: ${who}`,
      },
    });
    if (moved.count === 0) {
      throw new BadRequestException('This booking has already changed');
    }
    await this.removeReminders(bookingId);

    if (who === 'student') {
      await this.settlement.onBookingCompleted(bookingId, {
        blocked: false,
        flag: null,
      });
      return { status: BookingStatus.NO_SHOW, who, refund: null };
    }
    const refund = await this.refundBookingPayment(
      bookingId,
      adminUserId,
      'The instructor did not attend the session',
    );
    return { status: BookingStatus.NO_SHOW, who, refund };
  }

  /**
   * Completes confirmed bookings whose slot ended more than BOOKING_AUTO_COMPLETE_HOURS ago
   * (default 24) and that session monitoring did not flag, so the instructor's earnings are
   * released without an admin. Flagged sessions wait for an admin.
   */
  async autoCompleteDue(now = new Date()): Promise<number> {
    const hours = Number(process.env.BOOKING_AUTO_COMPLETE_HOURS ?? 24);
    const cutoff = new Date(
      now.getTime() - (Number.isFinite(hours) ? hours : 24) * 3_600_000,
    );
    const due = await this.prisma.booking.findMany({
      where: {
        status: BookingStatus.CONFIRMED,
        session_flag: null,
        slot: { ends_at: { lt: cutoff } },
      },
      select: { id: true },
      take: 200,
    });
    let completed = 0;
    for (const { id } of due) {
      try {
        await this.completeBooking(id, true);
        completed++;
      } catch (err) {
        this.logger.warn(
          `Could not auto-complete booking ${id}: ${(err as Error).message}`,
        );
      }
    }
    return completed;
  }

  /** Queues a notification email; a failure is logged and never undoes the booking change. */
  private async queueEmail(
    job: string,
    data: { email?: string | null } & Record<string, unknown>,
  ) {
    if (!data.email) return;
    try {
      await this.notificationsQueue.add(job, data);
    } catch (err) {
      this.logger.warn(
        `Could not queue ${job} email for booking ${String(data.bookingId)}: ${(err as Error).message}`,
      );
    }
  }

  private async removeReminders(bookingId: string) {
    for (const when of ['24h', '1h'] as const) {
      try {
        await this.notificationsQueue.remove(reminderJobId(bookingId, when));
      } catch {
        // Not queued, or already sent.
      }
    }
  }

  private async releaseSlot(tx: Prisma.TransactionClient, slotId: string) {
    await tx.$executeRaw`
      UPDATE "availability_slots"
      SET "current_participants" = GREATEST("current_participants" - 1, 0), "is_booked" = false
      WHERE "id" = ${slotId}::uuid`;
  }

  /** Refunds the settled payment for a booking, if there is one. Never throws. */
  private async refundBookingPayment(
    bookingId: string,
    requestedBy: string,
    reason: string,
  ) {
    const payment = await this.prisma.transaction.findFirst({
      where: {
        booking_id: bookingId,
        status: {
          in: [TransactionStatus.PAID, TransactionStatus.PARTIALLY_REFUNDED],
        },
      },
      select: { id: true },
    });
    if (!payment) return null;
    try {
      const outcome = await this.settlement.refund({
        transactionId: payment.id,
        reason,
        requestedBy,
        idempotencyKey: `refund:booking:${bookingId}`,
      });
      return { status: outcome.status, amount: outcome.amount };
    } catch (err) {
      this.logger.error(
        `Refund for booking ${bookingId} could not start: ${(err as Error).message}`,
      );
      return { status: 'failed', amount: 0 };
    }
  }

  // ── Queries ──────────────────────────────────────────────────────────────────

  async getStudentBookings(studentId: string) {
    return this.prisma.booking.findMany({
      where: { student_id: studentId },
      include: {
        instructor: { select: PUBLIC_INSTRUCTOR_SELECT },
        slot: true,
      },
      orderBy: { created_at: 'desc' },
    });
  }

  async getInstructorBookings(instructorUserId: string) {
    const profile = await this.prisma.instructorProfile.findUnique({
      where: { user_id: instructorUserId },
    });
    if (!profile) return [];
    return this.prisma.booking.findMany({
      where: { instructor_id: profile.id },
      // The instructor sees who booked and how to reach them, nothing else about the student.
      include: {
        student: {
          select: {
            id: true,
            first_name: true,
            last_name: true,
            image: true,
            email: true,
          },
        },
        slot: true,
      },
      orderBy: { created_at: 'desc' },
    });
  }

  /** Admin view of bookings with the people on both sides, 50 a page. */
  async listForAdmin(status: string | undefined, page: number) {
    const where = status ? { status } : {};
    const take = 50;
    const [items, total] = await Promise.all([
      this.prisma.booking.findMany({
        where,
        include: {
          slot: true,
          student: {
            select: {
              id: true,
              first_name: true,
              last_name: true,
              email: true,
            },
          },
          instructor: {
            select: {
              id: true,
              user: { select: { first_name: true, last_name: true } },
            },
          },
        },
        orderBy: { created_at: 'desc' },
        skip: (page - 1) * take,
        take,
      }),
      this.prisma.booking.count({ where }),
    ]);
    return { items, total, page, pageSize: take };
  }
}
