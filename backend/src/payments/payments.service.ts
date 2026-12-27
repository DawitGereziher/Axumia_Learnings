import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { createHash, randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import {
  QUEUE_NOTIFICATIONS,
  JOB_PAYMENT_RECEIVED,
  JOB_BOOKING_NEW,
  JOB_BID_ACCEPTED,
} from '../queue/queue.constants';
import {
  BookingStatus,
  HelpSessionStatus,
  PayoutStatus,
  SETTLED_TRANSACTION_STATUSES,
  TransactionStatus,
} from '../common/enums';
import { ChapaService } from '../finance/gateway/chapa.service';
import { PaymentGatewayService } from '../finance/gateway/payment-gateway.service';
import { interpretChapaVerification } from '../finance/gateway/chapa-verification';
import {
  SettlementService,
  SettlementResult,
} from '../finance/settlement/settlement.service';
import { CouponsService } from '../finance/coupons/coupons.service';
import { PayoutsService } from '../finance/payouts/payouts.service';
import { LedgerService } from '../finance/ledger/ledger.service';
import { FinanceSettings } from '../finance/finance.settings';
import { ACCOUNT } from '../finance/finance.constants';
import { fromMinor, minorToNumber, percentOf, toMinor } from '../finance/money';
import { frontendUrl } from '../config/frontend-url';
import { NotificationsInboxService } from '../notifications/inbox/notifications-inbox.service';
import { appMetrics } from '../observability/metrics';

type EntityType = 'course' | 'booking' | 'help_session';

export interface CheckoutResponse {
  checkoutUrl: string;
  txRef: string;
  amount: number;
  discount: number;
  /** True when nothing had to be paid (a 100 % coupon); access is already granted. */
  enrolledDirectly?: boolean;
}

export interface CheckoutOptions {
  couponCode?: string;
  idempotencyKey?: string;
}

interface CheckoutRequest extends CheckoutOptions {
  entityType: EntityType;
  entityId: string;
  userId: string;
  userEmail: string;
  userName: string;
  priceMinor: bigint;
  description: string;
  extraMetadata?: Record<string, string>;
}

const IDEMPOTENCY_KEY = /^[A-Za-z0-9_\-:.]{8,128}$/;
const FINAL_STATUSES = [
  ...SETTLED_TRANSACTION_STATUSES,
  TransactionStatus.FAILED,
] as string[];

/**
 * Checkout, gateway confirmation and the payment history views. Every change to money after
 * the gateway confirms is delegated to the finance module (SettlementService, PayoutsService).
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly chapa: ChapaService,
    private readonly gateway: PaymentGatewayService,
    private readonly settlement: SettlementService,
    private readonly coupons: CouponsService,
    private readonly payouts: PayoutsService,
    private readonly ledger: LedgerService,
    private readonly settings: FinanceSettings,
    private readonly config: ConfigService,
    @InjectQueue(QUEUE_NOTIFICATIONS)
    private readonly notificationsQueue: Queue,
    @Optional() private readonly inbox?: NotificationsInboxService,
  ) {}

  // ── Checkout ────────────────────────────────────────────────────────────────

  async initiateCoursePayment(
    userId: string,
    courseId: string,
    userEmail: string,
    userName: string,
    options: CheckoutOptions = {},
  ): Promise<CheckoutResponse> {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
    });
    // Drafts and archived courses are not for sale.
    if (!course || course.status !== 'published') {
      throw new NotFoundException('Course not found');
    }
    const price = toMinor(course.price.toString());
    if (price === 0n) {
      throw new BadRequestException(
        'This course is free. Please use the free enrollment endpoint.',
      );
    }
    const owned = await this.prisma.coursePurchase.findFirst({
      where: { user_id: userId, course_id: courseId, access_revoked_at: null },
      select: { id: true },
    });
    if (owned) throw new ForbiddenException('Course already paid');

    return this.startCheckout({
      entityType: 'course',
      entityId: courseId,
      userId,
      userEmail,
      userName,
      priceMinor: price,
      description: `Course: ${course.title}`,
      extraMetadata: { course_slug: course.slug },
      couponCode: options.couponCode,
      idempotencyKey: options.idempotencyKey,
    });
  }

  async initiateBookingPayment(
    userId: string,
    bookingId: string,
    userEmail: string,
    userName: string,
    options: CheckoutOptions = {},
  ): Promise<CheckoutResponse> {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: { instructor: true },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.student_id !== userId)
      throw new ForbiddenException('This booking does not belong to you');
    if (booking.status !== BookingStatus.AWAITING_PAYMENT) {
      throw new BadRequestException(
        `Booking cannot be checked out because its status is '${booking.status}'`,
      );
    }
    return this.startCheckout({
      entityType: 'booking',
      entityId: bookingId,
      userId,
      userEmail,
      userName,
      priceMinor: toMinor(
        (booking.price_paid ?? booking.instructor.hourly_rate).toString(),
      ),
      description: `Live tutoring session (${booking.session_type || '1-on-1'})`,
      idempotencyKey: options.idempotencyKey,
    });
  }

  async initiateHelpSessionPayment(
    userId: string,
    sessionId: string,
    userEmail: string,
    userName: string,
    options: CheckoutOptions = {},
  ): Promise<CheckoutResponse> {
    const session = await this.prisma.helpSession.findUnique({
      where: { id: sessionId },
      include: { bid: true, request: true },
    });
    if (!session) throw new NotFoundException('Help session not found');
    if (session.student_id !== userId)
      throw new ForbiddenException('This session does not belong to you');
    if (session.status !== HelpSessionStatus.AWAITING_PAYMENT) {
      throw new BadRequestException(
        `Help session cannot be checked out because its status is '${session.status}'`,
      );
    }
    // rate (cents) × hours (hundredths) / 100, rounded half up
    const rate = toMinor(session.bid.quoted_rate.toString());
    const hours = toMinor(session.bid.estimated_hours.toString());
    return this.startCheckout({
      entityType: 'help_session',
      entityId: sessionId,
      userId,
      userEmail,
      userName,
      priceMinor: (rate * hours + 50n) / 100n,
      description: `Help session: ${session.request.title}`,
      idempotencyKey: options.idempotencyKey,
    });
  }

  private async startCheckout(req: CheckoutRequest): Promise<CheckoutResponse> {
    if (
      req.idempotencyKey !== undefined &&
      !IDEMPOTENCY_KEY.test(req.idempotencyKey)
    ) {
      throw new BadRequestException(
        'Idempotency-Key must be 8 to 128 letters, digits, or - _ : .',
      );
    }
    if (req.priceMinor <= 0n)
      throw new BadRequestException('Nothing to pay for this item');
    if (req.idempotencyKey) {
      const replay = await this.replayCheckout(req);
      if (replay) return replay;
    }

    if (req.entityType !== 'course') {
      const alreadyPaid = await this.prisma.transaction.findFirst({
        where: {
          user_id: req.userId,
          status: {
            in: [TransactionStatus.PAID, TransactionStatus.PARTIALLY_REFUNDED],
          },
          metadata: { path: ['entity_id'], equals: req.entityId },
        },
        select: { id: true },
      });
      if (alreadyPaid)
        throw new ForbiddenException(
          `This ${req.entityType.replace('_', ' ')} is already paid`,
        );
    }

    const txRef = `${req.entityType.charAt(0)}${Date.now().toString(36)}${randomUUID().replace(/-/g, '').slice(0, 10)}`;
    const commission = this.settings.commissionPercent;
    const couponCode = req.couponCode?.trim()
      ? req.couponCode.trim().toUpperCase()
      : undefined;
    if (couponCode && req.entityType !== 'course') {
      throw new BadRequestException('Coupons apply to courses only');
    }

    const transaction = await this.prisma.$transaction(async (tx) => {
      // A new checkout replaces any unpaid one for the same item; its coupon use is returned.
      const stale = await tx.transaction.findMany({
        where: {
          user_id: req.userId,
          status: TransactionStatus.PENDING,
          metadata: { path: ['entity_id'], equals: req.entityId },
        },
        select: { id: true },
      });
      for (const old of stale) {
        await tx.transaction.update({
          where: { id: old.id },
          data: { status: TransactionStatus.ABANDONED },
        });
        await this.coupons.release(tx, old.id);
      }

      const created = await tx.transaction.create({
        data: {
          user_id: req.userId,
          amount: fromMinor(req.priceMinor),
          list_price: fromMinor(req.priceMinor),
          platform_fee: fromMinor(percentOf(req.priceMinor, commission)),
          currency: 'ETB',
          provider: 'chapa',
          provider_tx_ref: txRef,
          status: TransactionStatus.PENDING,
          idempotency_key: req.idempotencyKey ?? null,
          metadata: {
            entity_type: req.entityType,
            entity_id: req.entityId,
            item_title: req.description,
            commission_percent: commission,
            ...(couponCode ? { coupon_code: couponCode } : {}),
            ...(req.extraMetadata ?? {}),
          },
        },
      });
      if (!couponCode) return created;

      const quote = await this.coupons.reserve(tx, {
        code: couponCode,
        userId: req.userId,
        courseId: req.entityId,
        priceMinor: req.priceMinor,
        transactionId: created.id,
      });
      return tx.transaction.update({
        where: { id: created.id },
        data: {
          amount: fromMinor(quote.amount),
          discount_amount: fromMinor(quote.discount),
          platform_fee: fromMinor(percentOf(quote.amount, commission)),
          provider: quote.amount === 0n ? 'coupon' : 'chapa',
        },
      });
    });

    const amount = toMinor(transaction.amount.toString());
    const discount = toMinor(transaction.discount_amount.toString());
    const { frontendUrl, apiUrl } = this.urls();
    const successUrl = `${frontendUrl}/payment-success?ref=${txRef}`;
    const base = {
      txRef,
      amount: minorToNumber(amount),
      discount: minorToNumber(discount),
    };

    // Nothing to pay (100 % coupon): settle at once without the gateway.
    if (amount === 0n) {
      await this.prisma.transaction.update({
        where: { id: transaction.id },
        data: { checkout_url: successUrl },
      });
      await this.afterSettlement(await this.settlement.settle(transaction.id));
      return { ...base, checkoutUrl: successUrl, enrolledDirectly: true };
    }

    if (this.gateway.isMock()) {
      this.gateway.assertMockAllowed();
      this.logger.log(
        `[Dev-Mock] ${req.entityType} checkout ${txRef} settled without payment`,
      );
      await this.prisma.transaction.update({
        where: { id: transaction.id },
        data: { checkout_url: successUrl },
      });
      await this.afterSettlement(
        await this.settlement.settle(transaction.id, {
          reference: `mock-${txRef}`,
        }),
      );
      return { ...base, checkoutUrl: successUrl };
    }

    const [firstName, ...rest] = (req.userName || '').trim().split(/\s+/);
    try {
      const chapaRes = await this.chapa.initiatePayment({
        amount: Number(fromMinor(amount)),
        currency: 'ETB',
        email: req.userEmail,
        first_name: firstName || 'Student',
        last_name: rest.join(' '),
        tx_ref: txRef,
        callback_url: `${apiUrl}/api/payments/webhook/chapa`,
        return_url: successUrl,
        description: req.description.slice(0, 50),
      });
      const checkoutUrl = chapaRes.data.checkout_url;
      await this.prisma.transaction.update({
        where: { id: transaction.id },
        data: { checkout_url: checkoutUrl },
      });
      return { ...base, checkoutUrl };
    } catch (err) {
      this.logger.error(
        `Chapa checkout for ${txRef} failed: ${(err as Error).message}`,
      );
      await this.settlement.markFailed(transaction.id);
      throw new BadGatewayException(
        'The payment provider is not responding. Please try again.',
      );
    }
  }

  /** Same Idempotency-Key and same item gives the same checkout; a different item is refused. */
  private async replayCheckout(
    req: CheckoutRequest,
  ): Promise<CheckoutResponse | null> {
    const previous = await this.prisma.transaction.findUnique({
      where: {
        user_id_idempotency_key: {
          user_id: req.userId,
          idempotency_key: req.idempotencyKey!,
        },
      },
    });
    if (!previous) return null;
    const meta = (previous.metadata ?? {}) as Record<string, unknown>;
    const wantCoupon = req.couponCode?.trim()
      ? req.couponCode.trim().toUpperCase()
      : '';
    if (
      meta.entity_id !== req.entityId ||
      meta.entity_type !== req.entityType ||
      (typeof meta.coupon_code === 'string' ? meta.coupon_code : '') !==
        wantCoupon
    ) {
      throw new UnprocessableEntityException({
        message:
          'This Idempotency-Key was already used for a different checkout',
        code: 'IDEMPOTENCY_KEY_REUSED',
      });
    }
    const response = {
      txRef: previous.provider_tx_ref ?? '',
      amount: minorToNumber(toMinor(previous.amount.toString())),
      discount: minorToNumber(toMinor(previous.discount_amount.toString())),
    };
    if (
      previous.status === TransactionStatus.PENDING &&
      previous.checkout_url
    ) {
      return { ...response, checkoutUrl: previous.checkout_url };
    }
    if ((SETTLED_TRANSACTION_STATUSES as string[]).includes(previous.status)) {
      return {
        ...response,
        checkoutUrl:
          previous.checkout_url ??
          `${this.urls().frontendUrl}/payment-success?ref=${response.txRef}`,
        ...(previous.provider === 'coupon' ? { enrolledDirectly: true } : {}),
      };
    }
    throw new ConflictException({
      message: 'This checkout has expired. Start a new one.',
      code: 'CHECKOUT_EXPIRED',
    });
  }

  // ── Gateway confirmation ────────────────────────────────────────────────────

  /**
   * Chapa's webhook. The signature must match the raw body, and even then the payment is
   * re-verified with Chapa before anything is settled. Every call is recorded.
   */
  async handleChapaWebhook(
    rawBody: string | Buffer,
    signature: string,
  ): Promise<{ received: boolean; status?: string }> {
    const bodyText = Buffer.isBuffer(rawBody)
      ? rawBody.toString('utf8')
      : rawBody;
    const digest = createHash('sha256').update(bodyText).digest('hex');
    let txRef: string | null = null;
    let eventType: string | null = null;
    try {
      const payload = JSON.parse(bodyText) as Record<string, unknown>;
      txRef =
        typeof payload.tx_ref === 'string'
          ? payload.tx_ref.slice(0, 100)
          : null;
      eventType =
        typeof payload.event === 'string' ? payload.event.slice(0, 60) : null;
    } catch {
      // Unparseable bodies are recorded as ignored (or rejected when the signature fails).
    }

    const valid = this.chapa.verifyWebhookSignature(rawBody, signature);
    const record = async (outcome: string) => {
      appMetrics.paymentWebhooks.inc({ outcome });
      try {
        await this.prisma.paymentWebhookEvent.create({
          data: {
            tx_ref: txRef,
            event_type: eventType,
            signature_valid: valid,
            outcome,
            payload_sha256: digest,
          },
        });
      } catch (err) {
        this.logger.warn(`Could not record webhook: ${(err as Error).message}`);
      }
    };

    if (!valid) {
      this.logger.warn('Invalid Chapa webhook signature, rejecting');
      await record('rejected');
      throw new UnauthorizedException('Invalid webhook signature');
    }
    if (!txRef) {
      await record('ignored');
      return { received: true, status: 'ignored' };
    }

    try {
      const transaction = await this.prisma.transaction.findUnique({
        where: { provider_tx_ref: txRef },
      });
      if (!transaction) {
        await record('not_found');
        return { received: true, status: 'not_found' };
      }
      if (
        (SETTLED_TRANSACTION_STATUSES as string[]).includes(transaction.status)
      ) {
        await record('already_paid');
        return { received: true, status: 'already_paid' };
      }
      const status = await this.confirmWithGateway(transaction.id);
      await record(status === TransactionStatus.PAID ? 'settled' : status);
      return { received: true, status };
    } catch (err) {
      this.logger.error(
        `Webhook processing error for ${txRef}: ${(err as Error).message}`,
      );
      await record('error');
      return { received: true, status: 'processing_error' };
    }
  }

  /** The buyer's page polls this after returning from Chapa. Own transactions only. */
  async verifyPaymentStatus(txRef: string, userId: string) {
    const transaction = await this.prisma.transaction.findFirst({
      where: { provider_tx_ref: txRef, user_id: userId },
    });
    if (!transaction) return { status: 'not_found', txRef };

    let status = transaction.status;
    if (!FINAL_STATUSES.includes(status))
      status = await this.confirmWithGateway(transaction.id);

    const meta = (transaction.metadata ?? {}) as Record<string, unknown>;
    const receipt = await this.prisma.receipt.findFirst({
      where: { transaction_id: transaction.id, kind: 'receipt' },
      select: { id: true, number: true },
    });
    return {
      status,
      txRef,
      verified: FINAL_STATUSES.includes(status),
      amount: Number(transaction.amount),
      discount: Number(transaction.discount_amount),
      entityType: meta.entity_type ?? null,
      entityId: meta.entity_id ?? null,
      itemTitle: meta.item_title ?? null,
      courseSlug: meta.course_slug ?? null,
      bookingId: meta.entity_type === 'booking' ? meta.entity_id : null,
      helpSessionId:
        meta.entity_type === 'help_session' ? meta.entity_id : null,
      receipt,
    };
  }

  /** Chapa's GET callback: look the payment up by its reference and confirm it with Chapa. */
  async confirmByReference(txRef: string) {
    const ref = (txRef ?? '').trim();
    if (!ref || ref.length > 100) return { received: true, status: 'ignored' };
    const transaction = await this.prisma.transaction.findFirst({
      where: { provider_tx_ref: ref, provider: 'chapa' },
      select: { id: true, status: true },
    });
    if (!transaction) return { received: true, status: 'ignored' };
    const status = FINAL_STATUSES.includes(transaction.status)
      ? transaction.status
      : await this.confirmWithGateway(transaction.id);
    return { received: true, status };
  }

  /** Ask Chapa what happened to a payment and act on the answer. Returns the new status. */
  async confirmWithGateway(transactionId: string): Promise<string> {
    const t = await this.prisma.transaction.findUniqueOrThrow({
      where: { id: transactionId },
    });
    if (!t.provider_tx_ref || t.provider !== 'chapa') return t.status;
    let response: Awaited<ReturnType<ChapaService['verifyTransaction']>>;
    try {
      response = await this.chapa.verifyTransaction(t.provider_tx_ref);
    } catch (err) {
      appMetrics.paymentVerifications.inc({ outcome: 'error' });
      this.logger.warn(
        `Chapa verify for ${t.provider_tx_ref} failed: ${(err as Error).message}`,
      );
      return t.status;
    }
    const verdict = interpretChapaVerification(response, {
      txRef: t.provider_tx_ref,
      amount: t.amount,
      currency: t.currency,
    });
    appMetrics.paymentVerifications.inc({ outcome: verdict.outcome });

    if (verdict.outcome === 'success') {
      if (verdict.overpaidMinor > 0n) {
        this.logger.warn(
          `Payment ${t.provider_tx_ref} was overpaid by ${fromMinor(verdict.overpaidMinor)}`,
        );
      }
      const result = await this.settlement.settle(t.id, {
        reference: verdict.reference,
      });
      await this.afterSettlement(result);
      return result.status;
    }
    if (verdict.outcome === 'failed' || verdict.outcome === 'mismatch') {
      if (verdict.outcome === 'mismatch') {
        this.logger.error(
          `SECURITY: payment ${t.provider_tx_ref} rejected: ${verdict.reason}`,
        );
      }
      await this.settlement.markFailed(t.id);
      return TransactionStatus.FAILED;
    }
    return t.status;
  }

  /** Emails after a payment settles. A failure here never affects the payment. */
  private async afterSettlement(result: SettlementResult) {
    if (!result.settled) return;
    try {
      const t = await this.prisma.transaction.findUnique({
        where: { id: result.transactionId },
        include: { user: { select: { email: true } } },
      });
      if (!t) return;
      const meta = (t.metadata ?? {}) as Record<string, unknown>;
      const itemTitle = (meta.item_title as string) || 'Axumia purchase';
      await this.inbox?.notify(t.user_id, {
        type: 'payment_received',
        title: 'Payment received',
        body: `We received your payment of ${Number(t.amount)} ${t.currency} for ${itemTitle}.`,
        link: '/dashboard',
      });
      await this.notificationsQueue.add(JOB_PAYMENT_RECEIVED, {
        email: t.user.email,
        amount: Number(t.amount),
        currency: t.currency,
        itemTitle,
      });
      if (result.refundedLatePayment || !result.entityId) return;

      if (result.entityType === 'booking') {
        const booking = await this.prisma.booking.findUnique({
          where: { id: result.entityId },
          include: {
            instructor: { include: { user: { select: { email: true } } } },
            student: { select: { first_name: true, last_name: true } },
          },
        });
        await this.inbox?.notify(booking?.instructor.user_id, {
          type: 'booking_requested',
          title: 'New session request',
          body: 'A student booked and paid for a session with you. Confirm it with a meeting link or decline it.',
          link: '/instructor/bookings',
        });
        if (booking?.instructor.user.email) {
          await this.notificationsQueue.add(JOB_BOOKING_NEW, {
            instructorEmail: booking.instructor.user.email,
            bookingId: booking.id,
            studentName:
              `${booking.student.first_name || ''} ${booking.student.last_name || ''}`.trim() ||
              'Student',
          });
        }
      }
      if (result.entityType === 'help_session') {
        const session = await this.prisma.helpSession.findUnique({
          where: { id: result.entityId },
          include: {
            helper: { include: { user: { select: { email: true } } } },
            request: { select: { title: true } },
          },
        });
        // The helper learns the bid was accepted only once the student has paid.
        await this.inbox?.notify(session?.helper.user_id, {
          type: 'bid_accepted',
          title: 'Your help bid was accepted',
          body: session
            ? `Your bid on "${session.request.title}" was accepted and paid for.`
            : 'Your bid was accepted and paid for.',
          link: '/help-requests/bids',
        });
        if (session?.helper.user.email) {
          await this.notificationsQueue.add(JOB_BID_ACCEPTED, {
            email: session.helper.user.email,
            requestTitle: session.request.title,
            sessionId: session.id,
          });
          await this.notificationsQueue.add(JOB_PAYMENT_RECEIVED, {
            email: session.helper.user.email,
            amount: Number(t.amount),
            currency: t.currency,
            itemTitle: `Help Session: ${session.request.title}`,
          });
        }
      }
    } catch (err) {
      this.logger.error(
        `Could not queue payment emails: ${(err as Error).message}`,
      );
    }
  }

  // ── Maintenance and refunds (admin) ─────────────────────────────────────────

  cleanupAbandonedTransactions() {
    return this.settlement.expireAbandonedCheckouts();
  }

  async refundTransaction(
    txRef: string,
    requestedByUserId: string,
    amount?: number,
    reason?: string,
  ) {
    const outcome = await this.settlement.refund({
      txRef,
      amount,
      reason: reason || 'Customer requested refund',
      requestedBy: requestedByUserId,
    });
    if (outcome.status !== 'failed') await this.notifyRefund(txRef, outcome);
    return {
      status: outcome.status === 'succeeded' ? 'success' : outcome.status,
      message: outcome.message,
      txRef,
      amount: outcome.amount,
      refundId: outcome.refundId,
      transactionStatus: outcome.transactionStatus,
    };
  }

  /** In-app entry for the buyer when an admin refunds a payment. Never throws. */
  private async notifyRefund(
    txRef: string,
    outcome: { status: string; amount: number },
  ) {
    if (!this.inbox) return;
    try {
      const t = await this.prisma.transaction.findFirst({
        where: { provider_tx_ref: txRef },
        select: { user_id: true, currency: true },
      });
      await this.inbox.notify(t?.user_id, {
        type: 'refund',
        title:
          outcome.status === 'succeeded'
            ? 'Your refund was sent'
            : 'Your refund is on its way',
        body: `A refund of ${outcome.amount} ${t?.currency ?? 'ETB'} was ${outcome.status === 'succeeded' ? 'sent to your original payment method' : 'started; it can take a few days to arrive'}.`,
        link: '/dashboard',
      });
    } catch (err) {
      this.logger.warn(
        `Could not write the refund inbox entry for ${txRef}: ${(err as Error).message}`,
      );
    }
  }

  // ── History ─────────────────────────────────────────────────────────────────

  async getMyTransactions(userId: string, page = 1, limit = 20) {
    const take = Math.min(Math.max(Number(limit) || 20, 1), 100);
    const current = Math.max(Number(page) || 1, 1);
    const [data, total] = await this.prisma.$transaction([
      this.prisma.transaction.findMany({
        where: { user_id: userId },
        select: {
          id: true,
          amount: true,
          list_price: true,
          discount_amount: true,
          refunded_amount: true,
          status: true,
          provider_tx_ref: true,
          created_at: true,
          paid_at: true,
          currency: true,
          metadata: true,
          purchase_id: true,
          booking_id: true,
          help_session_id: true,
          receipts: { select: { id: true, number: true, kind: true } },
        },
        orderBy: { created_at: 'desc' },
        skip: (current - 1) * take,
        take,
      }),
      this.prisma.transaction.count({ where: { user_id: userId } }),
    ]);
    // metadata holds internal checkout details (commission rate, coupon reservation keys);
    // the buyer sees only what was bought.
    return {
      data: data.map(({ metadata, ...t }) => ({
        ...t,
        item: purchasedItem(metadata),
      })),
      total,
      page: current,
      limit: take,
    };
  }

  // ── Instructor earnings and payouts ─────────────────────────────────────────

  /** Earnings read from the ledger: sold, refunded, commission, held and available. */
  async getInstructorEarnings(instructorUserId: string) {
    const profile = await this.prisma.instructorProfile.findUnique({
      where: { user_id: instructorUserId },
    });
    if (!profile) throw new ForbiddenException('Instructor profile not found');

    const totals = await this.prisma.$queryRaw<
      { kind: string; code: string; total: bigint }[]
    >`
      SELECT e."kind", a."code", COALESCE(SUM(p."amount_minor"), 0)::bigint AS total
      FROM "journal_entries" e
      JOIN "ledger_postings" p ON p."entry_id" = e."id"
      JOIN "ledger_accounts" a ON a."id" = p."account_id"
      WHERE e."instructor_id" = ${profile.id}::uuid AND e."kind" IN ('sale', 'refund')
        AND a."code" IN (${ACCOUNT.GATEWAY}, ${ACCOUNT.COMMISSION})
      GROUP BY e."kind", a."code"`;
    const sum = (kind: string, code: string) =>
      BigInt(
        totals.find((row) => row.kind === kind && row.code === code)?.total ??
          0n,
      );
    const gross = sum('sale', ACCOUNT.GATEWAY);
    const refunded = -sum('refund', ACCOUNT.GATEWAY);
    const fees = -(
      sum('sale', ACCOUNT.COMMISSION) + sum('refund', ACCOUNT.COMMISSION)
    );
    const balances = await this.ledger.instructorBalances(profile.id);

    const paid = await this.prisma.payout.aggregate({
      where: { instructor_id: profile.id, status: PayoutStatus.PAID },
      _sum: { amount: true },
    });

    const entries = await this.prisma.journalEntry.findMany({
      where: { instructor_id: profile.id, kind: { in: ['sale', 'refund'] } },
      orderBy: { occurred_at: 'desc' },
      take: 100,
      include: {
        postings: { include: { account: { select: { code: true } } } },
      },
    });
    const txIds = [
      ...new Set(
        entries.map((e) => e.transaction_id).filter((id): id is string => !!id),
      ),
    ];
    const transactions = await this.prisma.transaction.findMany({
      where: { id: { in: txIds } },
      select: {
        id: true,
        metadata: true,
        funds_release_at: true,
        funds_released_at: true,
        user: { select: { first_name: true, last_name: true } },
      },
    });
    const byId = new Map(transactions.map((t) => [t.id, t]));

    return {
      grossEarned: minorToNumber(gross),
      refunded: minorToNumber(refunded),
      platformFees: minorToNumber(fees),
      netEarned: minorToNumber(gross - refunded - fees),
      totalPaidOut: Number(paid._sum.amount ?? 0),
      ...this.payouts.summary(balances),
      payouts: await this.payouts.listForInstructor(profile.id),
      earningsLedger: entries.map((e) => {
        const t = e.transaction_id ? byId.get(e.transaction_id) : undefined;
        const meta = (t?.metadata ?? {}) as Record<string, unknown>;
        const instructorShare = -e.postings
          .filter((p) => p.account.code.startsWith('LIABILITY:INSTRUCTOR_'))
          .reduce((s, p) => s + p.amount_minor, 0n);
        const grossPart = e.postings
          .filter((p) => p.account.code === ACCOUNT.GATEWAY)
          .reduce((s, p) => s + p.amount_minor, 0n);
        // Buyers are shown by first name and last initial only.
        const buyer = t?.user
          ? `${t.user.first_name ?? ''} ${(t.user.last_name ?? '').charAt(0)}`.trim() ||
            'Student'
          : 'Student';
        return {
          id: e.id,
          type:
            e.kind === 'refund'
              ? 'refund'
              : typeof meta.entity_type === 'string'
                ? meta.entity_type
                : 'sale',
          title:
            typeof meta.item_title === 'string'
              ? meta.item_title
              : (e.description ?? ''),
          student: buyer,
          amount: minorToNumber(grossPart),
          net: minorToNumber(instructorShare),
          available: !!t?.funds_released_at,
          availableFrom: t?.funds_released_at
            ? null
            : (t?.funds_release_at ?? null),
          date: e.occurred_at,
        };
      }),
    };
  }

  requestInstructorPayout(
    instructorUserId: string,
    dto: {
      amount: number;
      method: string;
      account_details: string;
      confirmation_code?: string;
    },
  ) {
    return this.payouts.request(instructorUserId, dto);
  }

  private urls(): { frontendUrl: string; apiUrl: string } {
    return {
      frontendUrl: frontendUrl(this.config.get<string>('FRONTEND_URL')),
      apiUrl:
        this.config.get<string>('API_PUBLIC_URL') ||
        `http://localhost:${this.config.get<string>('PORT') || 3000}`,
    };
  }
}

/** The buyer-facing description of what a transaction paid for. */
export function purchasedItem(metadata: unknown): {
  type: string | null;
  id: string | null;
  title: string | null;
  slug: string | null;
} {
  const meta =
    metadata && typeof metadata === 'object'
      ? (metadata as Record<string, unknown>)
      : {};
  const text = (v: unknown) => (typeof v === 'string' ? v : null);
  return {
    type: text(meta.entity_type),
    id: text(meta.entity_id),
    title: text(meta.item_title),
    slug: text(meta.course_slug),
  };
}
