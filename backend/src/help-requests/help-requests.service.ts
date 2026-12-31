import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
  Logger,
  Optional,
} from '@nestjs/common';
import { NotificationsInboxService } from '../notifications/inbox/notifications-inbox.service';
import { AdminAlertsService } from '../notifications/admin-alerts.service';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PaymentsService } from '../payments/payments.service';
import { SettlementService } from '../finance/settlement/settlement.service';
import { FinanceSettings } from '../finance/finance.settings';
import { HelpRequestStatus, HelpSessionStatus } from '../common/enums';
import { CreateHelpRequestDto } from './dto/create-help-request.dto';
import { CreateBidDto } from './dto/create-bid.dto';

const ZOOM_MEET_PATTERN =
  /^https:\/\/([a-z0-9-]+\.)*zoom\.us\/j\/|^https:\/\/meet\.google\.com\//;

@Injectable()
export class HelpRequestsService {
  private readonly logger = new Logger(HelpRequestsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly payments: PaymentsService,
    private readonly settlement: SettlementService,
    private readonly settings: FinanceSettings,
    @Optional() private readonly inbox?: NotificationsInboxService,
    @Optional() private readonly adminAlerts?: AdminAlertsService,
  ) {}

  // ── Student: Create a help request ─────────────────────────────────────────
  async createRequest(studentId: string, dto: CreateHelpRequestDto) {
    const title = (dto.title || dto.subject || 'Help Request').trim();
    const subjectArea = (dto.subject_area || dto.subject || 'General').trim();
    const rawBudget = dto.budget_max_per_hour ?? dto.budget ?? 100;
    const budget = Number(rawBudget);
    const estimatedHours = Number(dto.estimated_hours ?? 1);

    let validDeadline: Date;
    if (dto.deadline) {
      const parsed = new Date(dto.deadline);
      validDeadline = isNaN(parsed.getTime())
        ? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
        : parsed;
    } else {
      validDeadline = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    }

    return this.prisma.helpRequest.create({
      data: {
        student_id: studentId,
        title,
        description: dto.description.trim(),
        subject_area: subjectArea,
        budget_max_per_hour: budget > 0 ? budget : 100,
        estimated_hours: estimatedHours > 0 ? estimatedHours : 1,
        deadline: validDeadline,
        status: 'open',
      },
    });
  }

  // ── Public: Browse open requests (with optional subject filter) ─────────────
  /** Open requests, newest first unless sorted otherwise, with search and filters (part 25). */
  async listOpenRequests(
    subject?: string,
    filters: {
      q?: string;
      minBudget?: number;
      maxBudget?: number;
      sort?: 'newest' | 'deadline' | 'budget';
    } = {},
  ) {
    const q = filters.q?.trim().slice(0, 100);
    return this.prisma.helpRequest.findMany({
      where: {
        status: 'open',
        deadline: { gt: new Date() },
        ...(subject ? { subject_area: subject } : {}),
        ...(q
          ? {
              OR: [
                { title: { contains: q, mode: 'insensitive' as const } },
                { description: { contains: q, mode: 'insensitive' as const } },
              ],
            }
          : {}),
        ...(filters.minBudget !== undefined || filters.maxBudget !== undefined
          ? {
              budget_max_per_hour: {
                ...(filters.minBudget !== undefined && {
                  gte: filters.minBudget,
                }),
                ...(filters.maxBudget !== undefined && {
                  lte: filters.maxBudget,
                }),
              },
            }
          : {}),
      },
      include: {
        student: { select: { first_name: true, last_name: true, image: true } },
        _count: { select: { bids: true } },
      },
      orderBy:
        filters.sort === 'deadline'
          ? { deadline: 'asc' }
          : filters.sort === 'budget'
            ? { budget_max_per_hour: 'desc' }
            : { created_at: 'desc' },
      take: 100,
    });
  }

  /** Average session rating and count for each helper, so a student can compare bids. */
  private async helperRatings(helperIds: string[]) {
    if (!helperIds.length)
      return new Map<string, { average: number; count: number }>();
    const rows = await this.prisma.sessionReview.groupBy({
      by: ['instructor_id'],
      where: { instructor_id: { in: helperIds } },
      _avg: { overall_rating: true },
      _count: { _all: true },
    });
    return new Map(
      rows.map((r) => [
        r.instructor_id,
        {
          average: Math.round((r._avg.overall_rating ?? 0) * 10) / 10,
          count: r._count._all,
        },
      ]),
    );
  }

  /** When an unanswered "done" report confirms itself, so both sides can see the clock. */
  private autoConfirmAt(
    session: { helper_completed_at: Date | null; status: string } | null,
  ) {
    if (
      !session?.helper_completed_at ||
      session.status !== HelpSessionStatus.HELPER_COMPLETED
    ) {
      return null;
    }
    const hours = this.settings.number('HELP_SESSION_AUTO_CONFIRM_HOURS');
    return new Date(session.helper_completed_at.getTime() + hours * 3_600_000);
  }

  /**
   * One help request, shown according to who is asking:
   *  - the student who posted it and admins see every bid and the session;
   *  - a tutor sees only their own bid, and the session only if they are its helper;
   *  - anyone else sees the request and how many bids it has.
   * The session holds the meeting link, so it never goes to people outside it.
   */
  async getRequest(requestId: string, viewer: { id: string; role: string }) {
    const request = await this.prisma.helpRequest.findUnique({
      where: { id: requestId },
      include: {
        student: {
          select: { id: true, first_name: true, last_name: true, image: true },
        },
        bids: {
          include: {
            helper: {
              select: {
                id: true,
                user_id: true,
                user: {
                  select: { first_name: true, last_name: true, image: true },
                },
              },
            },
          },
          orderBy: { created_at: 'asc' },
        },
        session: true,
      },
    });
    if (!request) throw new NotFoundException('Help request not found');

    const isOwner = request.student_id === viewer.id;
    const isAdmin = viewer.role === 'admin';
    const ratings = await this.helperRatings(
      request.bids.map((b) => b.helper.id),
    );
    const strip = <T extends { helper: { id: string; user_id: string } }>(
      bid: T,
    ) => {
      const { user_id: _omit, ...helper } = bid.helper;
      return {
        ...bid,
        helper: { ...helper, rating: ratings.get(bid.helper.id) ?? null },
      };
    };
    const { bids, session: rawSession, ...rest } = request;
    const session = rawSession
      ? { ...rawSession, auto_confirm_at: this.autoConfirmAt(rawSession) }
      : null;

    if (isOwner || isAdmin) {
      return {
        ...rest,
        bid_count: bids.length,
        bids: bids.map(strip),
        session,
      };
    }
    const ownBids = bids.filter((b) => b.helper.user_id === viewer.id);
    const isSessionHelper =
      !!session && ownBids.some((b) => b.id === session.bid_id);
    return {
      ...rest,
      bid_count: bids.length,
      bids: ownBids.map(strip),
      session: isSessionHelper ? session : null,
    };
  }

  // ── Instructor: Submit a bid ────────────────────────────────────────────────
  async submitBid(
    instructorUserId: string,
    requestId: string,
    dto: CreateBidDto,
  ) {
    // Validate instructor is active and KYC-approved
    const profile = await this.prisma.instructorProfile.findUnique({
      where: { user_id: instructorUserId },
    });
    if (!profile) throw new ForbiddenException('Instructor profile not found');
    if (!profile.is_active || profile.kyc_status !== 'approved') {
      throw new ForbiddenException('Only approved instructors can submit bids');
    }

    const request = await this.prisma.helpRequest.findUnique({
      where: { id: requestId },
    });
    if (!request) throw new NotFoundException('Help request not found');
    if (request.status !== 'open')
      throw new BadRequestException('This request is no longer accepting bids');

    // Prevent bidding on own help request
    if (request.student_id === instructorUserId) {
      throw new BadRequestException(
        'You cannot submit a bid on your own help request',
      );
    }

    const quotedRate = Number(dto.quoted_rate ?? dto.amount);
    if (!quotedRate || quotedRate <= 0) {
      throw new BadRequestException(
        'A valid positive quoted rate (ETB/hr) is required',
      );
    }

    const estimatedHours = Math.max(
      0.25,
      Number(dto.estimated_hours ?? dto.hours ?? 1),
    );
    const message = (dto.message ?? dto.proposal ?? '').trim();
    if (!message) {
      throw new BadRequestException('A proposal message is required');
    }

    // Validate quoted rate is within student's budget
    if (quotedRate > Number(request.budget_max_per_hour)) {
      throw new BadRequestException(
        `Quoted rate (${quotedRate} ETB/hr) exceeds the student's maximum budget of ${request.budget_max_per_hour} ETB/hr`,
      );
    }

    // Check for existing bid
    const existingBid = await this.prisma.helpBid.findUnique({
      where: {
        request_id_helper_id: { request_id: requestId, helper_id: profile.id },
      },
    });
    if (existingBid)
      throw new ConflictException(
        'You have already submitted a bid for this request',
      );

    return this.prisma.helpBid.create({
      data: {
        request_id: requestId,
        helper_id: profile.id,
        quoted_rate: quotedRate,
        estimated_hours: estimatedHours,
        message: message,
        status: 'pending',
      },
      include: {
        helper: {
          include: {
            user: {
              select: {
                id: true,
                first_name: true,
                last_name: true,
                image: true,
              },
            },
          },
        },
      },
    });
  }

  // ── Student: Accept a bid → create session, reject other bids, initiate payment
  async acceptBid(
    studentId: string,
    bidId: string,
  ): Promise<{ session: any; checkoutUrl: string; txRef: string }> {
    // Load bid with full context (helper + student user data needed for payment)
    const bid = await this.prisma.helpBid.findUnique({
      where: { id: bidId },
      include: {
        request: { include: { student: true } },
        helper: { include: { user: true } },
      },
    });
    if (!bid) throw new NotFoundException('Bid not found');
    if (bid.request.student_id !== studentId) throw new ForbiddenException();
    if (bid.request.status !== 'open')
      throw new BadRequestException('Request is no longer open');
    if (bid.status !== 'pending')
      throw new BadRequestException('Bid is no longer pending');

    // One transaction, guarded on the request still being open, so two accepts at once
    // can't both win.
    const session = await this.prisma.$transaction(async (tx) => {
      const opened = await tx.helpRequest.updateMany({
        where: { id: bid.request_id, status: 'open' },
        data: { status: 'in_progress' },
      });
      const taken = await tx.helpBid.updateMany({
        where: { id: bidId, status: 'pending' },
        data: { status: 'accepted' },
      });
      if (opened.count === 0 || taken.count === 0) {
        throw new ConflictException('This request has already been taken');
      }
      await tx.helpBid.updateMany({
        where: {
          request_id: bid.request_id,
          id: { not: bidId },
          status: 'pending',
        },
        data: { status: 'rejected' },
      });
      // 'awaiting_payment' — the helper is not notified until payment is confirmed
      return tx.helpSession.create({
        data: {
          request_id: bid.request_id,
          bid_id: bidId,
          helper_id: bid.helper_id,
          student_id: studentId,
          status: 'awaiting_payment',
        },
      });
    });

    // Initiate payment — student must pay to confirm session
    const student = bid.request.student;
    const studentName =
      `${student.first_name || ''} ${student.last_name || ''}`.trim() ||
      student.email;
    let checkout: { checkoutUrl: string; txRef: string };
    try {
      checkout = await this.payments.initiateHelpSessionPayment(
        studentId,
        session.id,
        student.email,
        studentName,
      );
    } catch (err) {
      // Nothing was paid: put the request and its bids back as they were.
      await this.prisma.$transaction([
        this.prisma.helpSession.deleteMany({
          where: { id: session.id, status: 'awaiting_payment' },
        }),
        this.prisma.helpBid.updateMany({
          where: {
            request_id: bid.request_id,
            status: { in: ['accepted', 'rejected'] },
          },
          data: { status: 'pending' },
        }),
        this.prisma.helpRequest.updateMany({
          where: { id: bid.request_id, status: 'in_progress' },
          data: { status: 'open' },
        }),
      ]);
      throw err;
    }
    const { checkoutUrl, txRef } = checkout;

    // Helper notified only after payment is confirmed (via onHelpSessionPaymentConfirmed)
    return { session, checkoutUrl, txRef };
  }

  // ── Helper: Set meeting link ────────────────────────────────────────────────
  async setMeetingLink(
    helperUserId: string,
    sessionId: string,
    meetingLink: string,
  ) {
    if (!ZOOM_MEET_PATTERN.test(meetingLink)) {
      throw new BadRequestException(
        'Meeting link must be a valid Zoom or Google Meet URL',
      );
    }
    const session = await this.prisma.helpSession.findUnique({
      where: { id: sessionId },
      include: { helper: true },
    });
    if (!session) throw new NotFoundException('Session not found');
    if (session.helper.user_id !== helperUserId) throw new ForbiddenException();
    // Only once the student has paid, and not after the session is over.
    if (!['scheduled', 'in_progress'].includes(session.status)) {
      throw new BadRequestException(
        `Cannot set a meeting link on a session in status '${session.status}'`,
      );
    }

    return this.prisma.helpSession.update({
      where: { id: sessionId },
      data: {
        meeting_link: meetingLink,
        status: 'in_progress',
        started_at: session.started_at ?? new Date(),
      },
    });
  }

  // ── Helper: Update session details (for auto-created meetings) ───────────────
  async updateSession(
    helperUserId: string,
    sessionId: string,
    updates: { meeting_link?: string },
  ) {
    const session = await this.prisma.helpSession.findUnique({
      where: { id: sessionId },
      include: { helper: true },
    });
    if (!session) throw new NotFoundException('Session not found');
    if (session.helper.user_id !== helperUserId) throw new ForbiddenException();
    if (!['scheduled', 'in_progress'].includes(session.status)) {
      throw new BadRequestException(
        `Cannot change a session in status '${session.status}'`,
      );
    }

    const updateData: any = {};
    if (updates.meeting_link) {
      if (!ZOOM_MEET_PATTERN.test(updates.meeting_link)) {
        throw new BadRequestException(
          'Meeting link must be a valid Zoom or Google Meet URL',
        );
      }
      updateData.meeting_link = updates.meeting_link;

      // Auto-detect platform and meeting ID
      const platform = updates.meeting_link.includes('zoom.us')
        ? 'zoom'
        : updates.meeting_link.includes('meet.google.com')
          ? 'google'
          : null;

      if (platform === 'zoom') {
        const match = updates.meeting_link.match(/zoom\.us\/j\/(\d+)/);
        updateData.platform_meeting_id = match ? match[1] : null;
      } else if (platform === 'google') {
        const match = updates.meeting_link.match(
          /meet\.google\.com\/([a-z0-9-]+)/i,
        );
        updateData.platform_meeting_id = match ? match[1] : null;
      }

      updateData.platform = platform;

      // Only set status to in_progress if not already set
      if (session.status === 'scheduled') {
        updateData.status = 'in_progress';
        updateData.started_at = new Date();
      }
    }

    return this.prisma.helpSession.update({
      where: { id: sessionId },
      data: updateData,
    });
  }

  // ── Helper: Mark session done (step 1 of 2) ──────────────────────────────────

  /**
   * Helper reports session complete + actual hours.
   * Session moves to 'helper_completed' — student must confirm or it auto-confirms in 24h.
   * This prevents self-reported hours from immediately unlocking payouts.
   */
  async markHelperCompleted(
    helperUserId: string,
    sessionId: string,
    actualHours: number,
  ) {
    if (!actualHours || actualHours <= 0) {
      throw new BadRequestException('actualHours must be greater than zero');
    }
    const session = await this.prisma.helpSession.findUnique({
      where: { id: sessionId },
      include: { helper: true },
    });
    if (!session) throw new NotFoundException('Session not found');
    if (session.helper.user_id !== helperUserId) throw new ForbiddenException();
    if (!['scheduled', 'in_progress'].includes(session.status)) {
      throw new BadRequestException(
        `Cannot complete a session in status '${session.status}'`,
      );
    }

    const moved = await this.prisma.helpSession.updateMany({
      where: {
        id: sessionId,
        status: {
          in: [HelpSessionStatus.SCHEDULED, HelpSessionStatus.IN_PROGRESS],
        },
      },
      data: {
        status: HelpSessionStatus.HELPER_COMPLETED,
        actual_hours: actualHours,
        helper_completed_at: new Date(),
      },
    });
    if (moved.count === 0) {
      throw new BadRequestException('This session has already changed');
    }
    return this.prisma.helpSession.findUnique({ where: { id: sessionId } });
  }

  // ── Student: Confirm completion (step 2 of 2) ─────────────────────────────────

  /**
   * Student confirms the session is complete → triggers payout eligibility.
   * If student disputes instead, status becomes 'disputed' for admin review.
   */
  async confirmCompletion(
    studentId: string,
    sessionId: string,
    confirmed: boolean,
    reason?: string,
  ) {
    const session = await this.prisma.helpSession.findUnique({
      where: { id: sessionId },
      include: { request: true, helper: { select: { user_id: true } } },
    });
    if (!session) throw new NotFoundException('Session not found');
    if (session.student_id !== studentId) throw new ForbiddenException();
    if (session.status !== 'helper_completed') {
      throw new BadRequestException(
        `Session must be in 'helper_completed' status. Current: '${session.status}'`,
      );
    }

    if (confirmed) {
      return this.completeSession(sessionId, [
        HelpSessionStatus.HELPER_COMPLETED,
      ]);
    }
    // Student disputes: the money stays held until an admin decides.
    const why = reason?.trim() || null;
    const moved = await this.prisma.helpSession.updateMany({
      where: { id: sessionId, status: HelpSessionStatus.HELPER_COMPLETED },
      data: {
        status: HelpSessionStatus.DISPUTED,
        dispute_reason: why,
        disputed_at: new Date(),
      },
    });
    if (moved.count === 0) {
      throw new BadRequestException('This session has already changed');
    }
    // The helper can answer and add evidence; support decides (part 25)
    await this.inbox
      ?.notifyEventAndEmail(
        session.helper?.user_id,
        'help_session_disputed',
        { request: session.request?.title ?? '' },
        `/help-requests/${session.request_id}`,
      )
      .catch(() => undefined);
    await this.adminAlerts
      ?.alert({
        type: 'admin_help_dispute',
        title: 'A help session is disputed',
        body: 'A student disputed a help session. The payment is held until someone decides.',
        link: '/admin/disputes',
        area: 'support',
      })
      .catch(() => undefined);
    return this.prisma.helpSession.findUnique({ where: { id: sessionId } });
  }

  // ── Admin: Resolve a disputed session ─────────────────────────────────────────

  /**
   * An admin decides a session the student disputed (or one stuck after the helper reported
   * it done): `release` completes it and pays the helper; `refund` gives the student their
   * money back in full and cancels the session.
   */
  async resolveSession(
    sessionId: string,
    adminUserId: string,
    outcome: 'release' | 'refund',
    note?: string,
  ) {
    const result =
      outcome === 'release'
        ? await this.forceCompleteSession(sessionId)
        : await this.refundSession(sessionId, adminUserId, note);
    // Both sides hear the decision and the reason (part 25)
    const s = await this.prisma.helpSession.update({
      where: { id: sessionId },
      data: {
        resolution_note: note?.trim().slice(0, 1000) || null,
        resolved_at: new Date(),
      },
      select: {
        student_id: true,
        request_id: true,
        helper: { select: { user_id: true } },
        request: { select: { title: true } },
      },
    });
    for (const userId of [s.student_id, s.helper?.user_id]) {
      await this.inbox
        ?.notifyEventAndEmail(
          userId,
          'help_dispute_resolved',
          {
            request: s.request?.title ?? '',
            outcome,
            ...(note?.trim() ? { note: note.trim() } : {}),
          },
          `/help-requests/${s.request_id}`,
        )
        .catch(() => undefined);
    }
    return result;
  }

  private async refundSession(
    sessionId: string,
    adminUserId: string,
    note?: string,
  ) {
    const session = await this.prisma.helpSession.findUnique({
      where: { id: sessionId },
      include: { transaction: { select: { id: true } } },
    });
    if (!session) throw new NotFoundException('Session not found');
    if (
      ![
        HelpSessionStatus.DISPUTED,
        HelpSessionStatus.HELPER_COMPLETED,
        HelpSessionStatus.SCHEDULED,
        HelpSessionStatus.IN_PROGRESS,
      ].includes(session.status as HelpSessionStatus)
    ) {
      throw new BadRequestException(
        `Cannot refund a session in status '${session.status}'`,
      );
    }
    if (!session.transaction) {
      throw new BadRequestException('This session has no payment to refund');
    }
    const refund = await this.settlement.refund({
      transactionId: session.transaction.id,
      reason: note
        ? `Dispute resolved for the student: ${note}`
        : 'Dispute resolved for the student',
      requestedBy: adminUserId,
      idempotencyKey: `refund:help-session:${sessionId}`,
    });
    return {
      session: await this.prisma.helpSession.findUnique({
        where: { id: sessionId },
      }),
      refund,
    };
  }

  // ── Admin: Force-complete a session (e.g. after 24h auto-confirm) ────────────

  async forceCompleteSession(sessionId: string) {
    const session = await this.prisma.helpSession.findUnique({
      where: { id: sessionId },
      include: { request: true },
    });
    if (!session) throw new NotFoundException('Session not found');
    if (!['helper_completed', 'disputed'].includes(session.status)) {
      throw new BadRequestException(
        `Cannot force-complete a session in status '${session.status}'`,
      );
    }

    return this.completeSession(sessionId, [
      HelpSessionStatus.HELPER_COMPLETED,
      HelpSessionStatus.DISPUTED,
    ]);
  }

  /**
   * Confirms sessions whose helper reported completion and the student neither
   * confirmed nor disputed within the window (24 hours by default).
   */
  async autoConfirmDue(now = new Date()): Promise<number> {
    const hours = this.settings.number('HELP_SESSION_AUTO_CONFIRM_HOURS');
    const due = await this.prisma.helpSession.findMany({
      where: {
        status: HelpSessionStatus.HELPER_COMPLETED,
        helper_completed_at: {
          lte: new Date(now.getTime() - hours * 3600_000),
        },
      },
      select: { id: true },
      take: 200,
    });
    let confirmed = 0;
    for (const { id } of due) {
      try {
        await this.completeSession(id, [HelpSessionStatus.HELPER_COMPLETED]);
        confirmed++;
      } catch (err) {
        this.logger.warn(
          `Auto-confirm of help session ${id} skipped: ${(err as Error).message}`,
        );
      }
    }
    return confirmed;
  }

  /** Marks the session and its request complete, then makes the helper's earnings withdrawable. */
  private async completeSession(sessionId: string, from: string[]) {
    await this.prisma.$transaction(async (tx) => {
      const session = await tx.helpSession.findUnique({
        where: { id: sessionId },
        select: { request_id: true },
      });
      const moved = await tx.helpSession.updateMany({
        where: { id: sessionId, status: { in: from } },
        data: { status: HelpSessionStatus.COMPLETED, completed_at: new Date() },
      });
      if (!session || moved.count === 0) {
        throw new BadRequestException('This session has already changed');
      }
      await tx.helpRequest.update({
        where: { id: session.request_id },
        data: { status: HelpRequestStatus.COMPLETED },
      });
    });
    await this.settlement.onHelpSessionCompleted(sessionId);
    return this.prisma.helpSession.findUnique({ where: { id: sessionId } });
  }

  // ── Student: Cancel open request ────────────────────────────────────────────
  async cancelRequest(studentId: string, requestId: string) {
    const request = await this.prisma.helpRequest.findUnique({
      where: { id: requestId },
    });
    if (!request) throw new NotFoundException('Request not found');
    if (request.student_id !== studentId) throw new ForbiddenException();
    if (request.status !== 'open') {
      throw new BadRequestException('Only open requests can be cancelled');
    }
    return this.prisma.helpRequest.update({
      where: { id: requestId },
      data: { status: 'cancelled' },
    });
  }

  // ── Student: My posted requests ─────────────────────────────────────────────
  async getMyRequests(studentId: string) {
    const rows = await this.prisma.helpRequest.findMany({
      where: { student_id: studentId },
      include: {
        _count: { select: { bids: true } },
        session: true,
      },
      orderBy: { created_at: 'desc' },
    });
    return rows.map((r) => ({
      ...r,
      session: r.session
        ? { ...r.session, auto_confirm_at: this.autoConfirmAt(r.session) }
        : null,
    }));
  }

  // ── Instructor: My bids + bid withdrawal ─────────────────────────────────────

  async getMyBids(instructorUserId: string) {
    const profile = await this.prisma.instructorProfile.findUnique({
      where: { user_id: instructorUserId },
    });
    if (!profile) throw new NotFoundException('Instructor profile not found');
    const rows = await this.prisma.helpBid.findMany({
      where: { helper_id: profile.id },
      include: { request: true, session: true },
      orderBy: { created_at: 'desc' },
    });
    return rows.map((r) => ({
      ...r,
      session: r.session
        ? { ...r.session, auto_confirm_at: this.autoConfirmAt(r.session) }
        : null,
    }));
  }

  async withdrawBid(instructorUserId: string, bidId: string) {
    const profile = await this.prisma.instructorProfile.findUnique({
      where: { user_id: instructorUserId },
    });
    if (!profile) throw new ForbiddenException('Instructor profile not found');

    const bid = await this.prisma.helpBid.findUnique({ where: { id: bidId } });
    if (!bid) throw new NotFoundException('Bid not found');
    if (bid.helper_id !== profile.id) throw new ForbiddenException();
    if (bid.status !== 'pending') {
      throw new BadRequestException('Only pending bids can be withdrawn');
    }

    return this.prisma.helpBid.delete({ where: { id: bidId } });
  }

  // ── Admin: All requests with full details ───────────────────────────────────
  async adminListAll() {
    return this.prisma.helpRequest.findMany({
      include: {
        student: { select: { first_name: true, last_name: true, email: true } },
        _count: { select: { bids: true } },
        session: { include: { transaction: true } },
      },
      orderBy: { created_at: 'desc' },
    });
  }
}
