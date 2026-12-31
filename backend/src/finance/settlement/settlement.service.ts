import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  BookingStatus,
  HelpSessionStatus,
  RefundStatus,
  TransactionStatus,
} from '../../common/enums';
import { ACCOUNT, EntryKind } from '../finance.constants';
import { FinanceSettings } from '../finance.settings';
import { LedgerService, Tx } from '../ledger/ledger.service';
import { ReceiptsService } from '../receipts/receipts.service';
import { CouponsService } from '../coupons/coupons.service';
import { PaymentGatewayService } from '../gateway/payment-gateway.service';
import {
  fromMinor,
  minorToNumber,
  splitProportionally,
  toMinor,
} from '../money';

type EntityType = 'course' | 'booking' | 'help_session';

interface TransactionRow {
  id: string;
  user_id: string;
  amount: Prisma.Decimal;
  platform_fee: Prisma.Decimal;
  currency: string;
  status: string;
  provider_tx_ref: string | null;
  metadata: Prisma.JsonValue;
  instructor_id: string | null;
  list_price: Prisma.Decimal | null;
  discount_amount: Prisma.Decimal;
  refunded_amount: Prisma.Decimal;
  funds_release_at: Date | null;
  funds_released_at: Date | null;
  purchase_id: string | null;
  booking_id: string | null;
  help_session_id: string | null;
}

export interface SettlementResult {
  settled: boolean;
  status: string;
  transactionId: string;
  entityType: EntityType | null;
  entityId: string | null;
  /** The item was cancelled before the money arrived; a refund has been requested. */
  refundedLatePayment?: boolean;
}

export interface RefundOutcome {
  refundId: string;
  status: RefundStatus;
  amount: number;
  transactionStatus: string;
  message: string;
}

const HOUR = 60 * 60 * 1000;
const SETTLEABLE = [
  TransactionStatus.PENDING,
  TransactionStatus.ABANDONED,
  TransactionStatus.FAILED,
] as string[];
const REFUNDABLE = [
  TransactionStatus.PAID,
  TransactionStatus.PARTIALLY_REFUNDED,
] as string[];

function entityOf(metadata: Prisma.JsonValue): {
  type: EntityType | null;
  id: string | null;
} {
  const meta = (metadata ?? {}) as Record<string, unknown>;
  const type = meta.entity_type;
  const id = meta.entity_id;
  return {
    type:
      type === 'course' || type === 'booking' || type === 'help_session'
        ? type
        : null,
    id: typeof id === 'string' ? id : null,
  };
}

/**
 * Everything that moves money after checkout: settling a verified payment, deciding when an
 * instructor's earnings become withdrawable, and refunds. Each step is one database
 * transaction that updates the business records and posts the matching ledger entry together.
 */
@Injectable()
export class SettlementService {
  private readonly logger = new Logger(SettlementService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly receipts: ReceiptsService,
    private readonly coupons: CouponsService,
    private readonly gateway: PaymentGatewayService,
    private readonly settings: FinanceSettings,
  ) {}

  // ── Settlement ──────────────────────────────────────────────────────────────

  /**
   * Record a payment the gateway confirmed (or a zero-amount coupon order). Exactly once per
   * transaction, whichever of webhook, client polling or reconciliation gets here first.
   */
  async settle(
    transactionId: string,
    gateway: { reference?: string | null } = {},
  ): Promise<SettlementResult> {
    const result = await this.prisma.$transaction(async (tx) => {
      const t = await this.lockTransaction(tx, transactionId);
      const { type, id } = entityOf(t.metadata);
      if (!SETTLEABLE.includes(t.status)) {
        return {
          settled: false,
          status: t.status,
          transactionId,
          entityType: type,
          entityId: id,
        };
      }
      if (!type || !id)
        throw new Error(`Transaction ${transactionId} has no entity to settle`);

      const now = new Date();
      const link = await this.linkEntity(tx, t, type, id);
      const releaseAt =
        type === 'course'
          ? new Date(
              now.getTime() +
                this.settings.number('FINANCE_COURSE_HOLD_DAYS') * 24 * HOUR,
            )
          : null;

      await tx.transaction.update({
        where: { id: t.id },
        data: {
          status: TransactionStatus.PAID,
          paid_at: now,
          provider_reference: gateway.reference ?? undefined,
          instructor_id: link.instructorId,
          funds_release_at: link.lateForCancelledItem ? null : releaseAt,
          purchase_id: link.purchaseId ?? undefined,
          booking_id: type === 'booking' ? id : undefined,
          help_session_id: type === 'help_session' ? id : undefined,
        },
      });

      const gross = toMinor(t.amount.toString());
      const fee = toMinor(t.platform_fee.toString());
      if (gross > 0n) {
        await this.ledger.post(tx, {
          kind: EntryKind.SALE,
          idempotencyKey: `sale:${t.id}`,
          description: `Payment ${t.provider_tx_ref ?? t.id}`,
          currency: t.currency,
          transactionId: t.id,
          instructorId: link.instructorId,
          occurredAt: now,
          lines: [
            { account: ACCOUNT.GATEWAY, amount: gross },
            { account: ACCOUNT.COMMISSION, amount: -fee },
            {
              account: ACCOUNT.instructorHeld(link.instructorId),
              amount: -(gross - fee),
            },
          ],
        });
      }

      await this.coupons.redeem(tx, t.id);
      const buyer = await tx.user.findUnique({
        where: { id: t.user_id },
        select: { first_name: true, last_name: true, email: true },
      });
      await this.receipts.issueReceipt(tx, t, {
        name:
          `${buyer?.first_name ?? ''} ${buyer?.last_name ?? ''}`.trim() ||
          'Customer',
        email: buyer?.email ?? '',
      });

      return {
        settled: true,
        status: TransactionStatus.PAID,
        transactionId,
        entityType: type,
        entityId: id,
        refundedLatePayment: link.lateForCancelledItem,
      };
    });

    if (
      result.refundedLatePayment &&
      toMinor((await this.amountOf(transactionId)).toString()) > 0n
    ) {
      // Money arrived for a booking or help session that had already been cancelled
      // (usually because checkout expired). Give it back automatically.
      await this.refund({
        transactionId,
        reason: 'Payment arrived after the booking or session was cancelled',
        requestedBy: null,
        idempotencyKey: `late-payment:${transactionId}`,
      });
    }
    return result;
  }

  /** Mark a pending checkout as failed (gateway said no) and give back any coupon use. */
  async markFailed(transactionId: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const t = await this.lockTransaction(tx, transactionId);
      if (
        t.status !== TransactionStatus.PENDING &&
        t.status !== TransactionStatus.ABANDONED
      ) {
        return false;
      }
      await tx.transaction.update({
        where: { id: t.id },
        data: { status: TransactionStatus.FAILED },
      });
      await this.coupons.release(tx, t.id);
      return true;
    });
  }

  /**
   * Expire checkouts nobody paid for: transactions pending longer than the checkout window
   * become abandoned (coupon uses are returned), and bookings or help sessions still waiting
   * for that payment are cancelled so the slot is free again.
   */
  async expireAbandonedCheckouts(
    now = new Date(),
  ): Promise<{ abandoned: number; bookings: number; sessions: number }> {
    const threshold = new Date(
      now.getTime() -
        this.settings.number('CHECKOUT_EXPIRY_MINUTES') * 60 * 1000,
    );
    const stale = await this.prisma.transaction.findMany({
      where: {
        status: TransactionStatus.PENDING,
        created_at: { lt: threshold },
      },
      select: { id: true },
      take: 1000,
    });
    let abandoned = 0;
    for (const { id } of stale) {
      const changed = await this.prisma.$transaction(async (tx) => {
        const t = await this.lockTransaction(tx, id);
        if (t.status !== TransactionStatus.PENDING) return false;
        await tx.transaction.update({
          where: { id },
          data: { status: TransactionStatus.ABANDONED },
        });
        await this.coupons.release(tx, id);
        return true;
      });
      if (changed) abandoned += 1;
    }

    let bookings = 0;
    const stuckBookings = await this.prisma.booking.findMany({
      where: {
        status: BookingStatus.AWAITING_PAYMENT,
        created_at: { lt: threshold },
      },
      select: { id: true },
      take: 1000,
    });
    for (const { id } of stuckBookings) {
      const hasLivePayment = await this.prisma.transaction.count({
        where: {
          status: TransactionStatus.PENDING,
          metadata: { path: ['entity_id'], equals: id },
        },
      });
      if (hasLivePayment > 0) continue;
      if (
        await this.cancelBookingAndFreeSlot(this.prisma, id, [
          BookingStatus.AWAITING_PAYMENT,
        ])
      ) {
        bookings += 1;
      }
    }

    const expiring = await this.prisma.helpSession.findMany({
      where: {
        status: HelpSessionStatus.AWAITING_PAYMENT,
        created_at: { lt: threshold },
        NOT: { id: { in: await this.pendingEntityIds('help_session') } },
      },
      select: { id: true, request_id: true },
    });
    const stuckSessions = await this.prisma.helpSession.updateMany({
      where: {
        id: { in: expiring.map((x) => x.id) },
        status: HelpSessionStatus.AWAITING_PAYMENT,
      },
      data: { status: HelpSessionStatus.CANCELLED },
    });
    // The request would otherwise stay "in progress" forever with its other bids rejected.
    // A request holds one session, so the student posts it again to get new bids.
    if (expiring.length) {
      await this.prisma.helpRequest.updateMany({
        where: {
          id: { in: expiring.map((x) => x.request_id) },
          status: 'in_progress',
        },
        data: { status: 'cancelled' },
      });
    }

    if (abandoned || bookings || stuckSessions.count) {
      this.logger.log(
        `Expired checkouts: ${abandoned} transactions, ${bookings} bookings, ${stuckSessions.count} help sessions`,
      );
    }
    return { abandoned, bookings, sessions: stuckSessions.count };
  }

  // ── Hold window and release ─────────────────────────────────────────────────

  /** Booking finished: earnings become withdrawable after the hold, unless monitoring blocked it. */
  async onBookingCompleted(
    bookingId: string,
    opts: { blocked: boolean; flag?: string | null },
  ) {
    if (opts.blocked) return;
    const hours =
      opts.flag === 'short_session'
        ? this.settings.number('FINANCE_SHORT_SESSION_HOLD_HOURS')
        : this.settings.number('FINANCE_BOOKING_HOLD_HOURS');
    await this.scheduleRelease(
      { booking_id: bookingId },
      new Date(Date.now() + hours * HOUR),
    );
  }

  /** An admin cleared a monitoring flag: release a completed booking's earnings now. */
  async onBookingFlagCleared(bookingId: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      select: { status: true },
    });
    if (booking?.status === BookingStatus.COMPLETED) {
      await this.scheduleRelease({ booking_id: bookingId }, new Date());
    }
  }

  /** Student confirmed (or the auto-confirm ran, or an admin resolved a dispute). */
  async onHelpSessionCompleted(sessionId: string) {
    await this.scheduleRelease({ help_session_id: sessionId }, new Date());
  }

  /** Admin override for disputes: make a payment's remaining earnings withdrawable now. */
  async releaseNow(transactionId: string) {
    const t = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
    });
    if (!t) throw new NotFoundException('Transaction not found');
    if (!REFUNDABLE.includes(t.status)) {
      throw new BadRequestException(
        `A ${t.status} payment has no earnings to release`,
      );
    }
    await this.prisma.transaction.updateMany({
      where: { id: transactionId, funds_released_at: null },
      data: { funds_release_at: new Date() },
    });
    return this.releaseOne(transactionId);
  }

  /** Post release entries for every payment whose hold has ended. Run by the scheduler. */
  async releaseDue(now = new Date()): Promise<number> {
    const due = await this.prisma.transaction.findMany({
      where: {
        status: { in: REFUNDABLE },
        funds_release_at: { lte: now },
        funds_released_at: null,
      },
      select: { id: true },
      orderBy: { funds_release_at: 'asc' },
      take: 500,
    });
    let released = 0;
    for (const { id } of due) {
      try {
        if (await this.releaseOne(id, now)) released += 1;
      } catch (err) {
        this.logger.error(
          `Could not release earnings for ${id}: ${(err as Error).message}`,
        );
      }
    }
    return released;
  }

  private async releaseOne(
    transactionId: string,
    now = new Date(),
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const t = await this.lockTransaction(tx, transactionId);
      if (
        t.funds_released_at ||
        !t.funds_release_at ||
        t.funds_release_at > now
      )
        return false;
      if (!REFUNDABLE.includes(t.status) || !t.instructor_id) return false;
      const held = await this.heldForTransaction(tx, t.id, t.instructor_id);
      if (held > 0n) {
        await this.ledger.post(tx, {
          kind: EntryKind.RELEASE,
          idempotencyKey: `release:${t.id}`,
          description: `Earnings available from payment ${t.provider_tx_ref ?? t.id}`,
          currency: t.currency,
          transactionId: t.id,
          instructorId: t.instructor_id,
          occurredAt: now,
          lines: [
            { account: ACCOUNT.instructorHeld(t.instructor_id), amount: held },
            {
              account: ACCOUNT.instructorAvailable(t.instructor_id),
              amount: -held,
            },
          ],
        });
      }
      await tx.transaction.update({
        where: { id: t.id },
        data: { funds_released_at: now },
      });
      return true;
    });
  }

  private async scheduleRelease(
    where: { booking_id: string } | { help_session_id: string },
    at: Date,
  ) {
    await this.prisma.transaction.updateMany({
      where: { ...where, status: { in: REFUNDABLE }, funds_released_at: null },
      data: { funds_release_at: at },
    });
  }

  /** What is still held for one payment: its share credited to HELD minus refunds taken from HELD. */
  private async heldForTransaction(
    tx: Tx,
    transactionId: string,
    instructorId: string,
  ): Promise<bigint> {
    const rows = await tx.$queryRaw<{ total: bigint }[]>`
      SELECT COALESCE(SUM(p."amount_minor"), 0)::bigint AS total
      FROM "ledger_postings" p
      JOIN "ledger_accounts" a ON a."id" = p."account_id"
      JOIN "journal_entries" e ON e."id" = p."entry_id"
      WHERE e."transaction_id" = ${transactionId}::uuid AND a."code" = ${ACCOUNT.instructorHeld(instructorId)}`;
    return -(rows[0]?.total ?? 0n);
  }

  // ── Refunds ─────────────────────────────────────────────────────────────────

  /**
   * Refund part or all of a settled payment. The refund row is created first (so two admins
   * cannot refund the same money twice), then the gateway is asked, then the ledger entry,
   * credit note and access changes are written together.
   */
  async refund(args: {
    transactionId?: string;
    txRef?: string;
    amount?: number;
    reason: string;
    requestedBy: string | null;
    idempotencyKey?: string;
  }): Promise<RefundOutcome> {
    const found = await this.prisma.transaction.findFirst({
      where: args.transactionId
        ? { id: args.transactionId }
        : { provider_tx_ref: args.txRef },
      select: { id: true },
    });
    if (!found) throw new NotFoundException('Transaction not found');

    const key = args.idempotencyKey ?? `refund:${found.id}:${Date.now()}`;
    const existing = await this.prisma.refund.findUnique({
      where: { idempotency_key: key },
    });
    if (existing) return this.describeRefund(existing.id);

    const refund = await this.prisma.$transaction(async (tx) => {
      const t = await this.lockTransaction(tx, found.id);
      if (!REFUNDABLE.includes(t.status)) {
        throw new BadRequestException(
          `Only paid transactions can be refunded. Current status: ${t.status}`,
        );
      }
      const gross = toMinor(t.amount.toString());
      const pending = await tx.refund.aggregate({
        where: { transaction_id: t.id, status: RefundStatus.PENDING },
        _sum: { amount: true },
      });
      const remaining =
        gross -
        toMinor(t.refunded_amount.toString()) -
        toMinor((pending._sum.amount ?? 0).toString());
      const amount =
        args.amount !== undefined ? toMinor(args.amount) : remaining;
      if (amount <= 0n || amount > remaining) {
        throw new BadRequestException(
          `Refund amount must be more than 0 and at most ${fromMinor(remaining)} ${t.currency}`,
        );
      }
      return tx.refund.create({
        data: {
          transaction_id: t.id,
          amount: fromMinor(amount),
          currency: t.currency,
          reason: args.reason.slice(0, 500),
          requested_by: args.requestedBy,
          idempotency_key: key,
          status: RefundStatus.PENDING,
        },
      });
    });

    return this.executeRefund(refund.id);
  }

  /** Ask the gateway again for a refund that failed (admin action). */
  async retryRefund(refundId: string): Promise<RefundOutcome> {
    const refund = await this.prisma.refund.findUnique({
      where: { id: refundId },
    });
    if (!refund) throw new NotFoundException('Refund not found');
    if (refund.status !== RefundStatus.FAILED) {
      throw new ConflictException(
        `Refund is ${refund.status}; only failed refunds can be retried`,
      );
    }
    await this.prisma.refund.updateMany({
      where: { id: refundId, status: RefundStatus.FAILED },
      data: { status: RefundStatus.PENDING, failure_reason: null },
    });
    return this.executeRefund(refundId);
  }

  private async executeRefund(refundId: string): Promise<RefundOutcome> {
    const refund = await this.prisma.refund.findUniqueOrThrow({
      where: { id: refundId },
      include: {
        transaction: { select: { provider_tx_ref: true, provider: true } },
      },
    });
    if (refund.status !== RefundStatus.PENDING)
      return this.describeRefund(refundId);

    const amount = toMinor(refund.amount.toString());
    // Zero-amount coupon orders never reach Chapa; nothing to send back.
    const viaGateway =
      refund.transaction.provider === 'chapa' &&
      !!refund.transaction.provider_tx_ref;
    const result = viaGateway
      ? await this.gateway.refund(
          refund.transaction.provider_tx_ref!,
          amount,
          refund.reason,
        )
      : { ok: true, reference: null, message: 'No gateway payment to return' };

    if (!result.ok) {
      await this.prisma.refund.update({
        where: { id: refundId },
        data: {
          status: RefundStatus.FAILED,
          failure_reason: result.message.slice(0, 500),
        },
      });
      this.logger.warn(
        `Refund ${refundId} failed at the gateway: ${result.message}`,
      );
      return this.describeRefund(refundId, result.message);
    }

    await this.prisma.$transaction(async (tx) => {
      const t = await this.lockTransaction(tx, refund.transaction_id);
      const current = await tx.refund.findUniqueOrThrow({
        where: { id: refundId },
      });
      if (current.status !== RefundStatus.PENDING) return;

      const gross = toMinor(t.amount.toString());
      const fee = toMinor(t.platform_fee.toString());
      const alreadyRefunded = toMinor(t.refunded_amount.toString());
      const alreadyFee = await this.feeReturnedSoFar(tx, t.id);
      const split = splitProportionally({
        gross,
        fee,
        part: amount,
        alreadyRefunded,
        alreadyFee,
      });
      const instructorAccount =
        t.funds_released_at && t.instructor_id
          ? ACCOUNT.instructorAvailable(t.instructor_id)
          : ACCOUNT.instructorHeld(t.instructor_id ?? 'unknown');
      if (!t.instructor_id && split.instructor !== 0n) {
        throw new Error(
          `Transaction ${t.id} has no instructor; run finance:backfill first`,
        );
      }

      await this.ledger.post(tx, {
        kind: EntryKind.REFUND,
        idempotencyKey: `refund:${refundId}`,
        description: `Refund ${fromMinor(amount)} ${t.currency} of payment ${t.provider_tx_ref ?? t.id}`,
        currency: t.currency,
        transactionId: t.id,
        refundId,
        instructorId: t.instructor_id,
        createdBy: current.requested_by,
        lines: [
          { account: ACCOUNT.COMMISSION, amount: split.fee },
          { account: instructorAccount, amount: split.instructor },
          { account: ACCOUNT.GATEWAY, amount: -amount },
        ],
      });

      const refundedTotal = alreadyRefunded + amount;
      const full = refundedTotal >= gross;
      await tx.transaction.update({
        where: { id: t.id },
        data: {
          refunded_amount: fromMinor(refundedTotal),
          status: full
            ? TransactionStatus.REFUNDED
            : TransactionStatus.PARTIALLY_REFUNDED,
        },
      });
      await tx.refund.update({
        where: { id: refundId },
        data: {
          status: RefundStatus.SUCCEEDED,
          provider_reference: result.reference,
          completed_at: new Date(),
        },
      });
      if (full) await this.undoFulfilment(tx, t);

      const buyer = await tx.user.findUnique({
        where: { id: t.user_id },
        select: { first_name: true, last_name: true, email: true },
      });
      await this.receipts.issueCreditNote(tx, current, t, {
        name:
          `${buyer?.first_name ?? ''} ${buyer?.last_name ?? ''}`.trim() ||
          'Customer',
        email: buyer?.email ?? '',
      });
    });

    this.logger.log(`Refund ${refundId} succeeded (${fromMinor(amount)})`);
    return this.describeRefund(refundId, result.message);
  }

  /** A full refund takes back what was bought: course access, the booking slot, the help session. */
  private async undoFulfilment(tx: Tx, t: TransactionRow) {
    const { type, id } = entityOf(t.metadata);
    let refundedCourseId: string | null = null;
    if (t.purchase_id) {
      const purchase = await tx.coursePurchase.update({
        where: { id: t.purchase_id },
        data: { access_revoked_at: new Date() },
        select: { course_id: true },
      });
      refundedCourseId = purchase.course_id;
    } else if (type === 'course' && id) {
      await tx.coursePurchase.updateMany({
        where: { user_id: t.user_id, course_id: id },
        data: { access_revoked_at: new Date() },
      });
      refundedCourseId = id;
    }
    if (refundedCourseId) {
      // A refunded course is no longer certified (phase 4); verification shows the revocation
      await tx.certificate.updateMany({
        where: {
          user_id: t.user_id,
          course_id: refundedCourseId,
          revoked_at: null,
        },
        data: { revoked_at: new Date(), revocation_reason: 'refunded' },
      });
    }
    const bookingId = t.booking_id ?? (type === 'booking' ? id : null);
    if (bookingId) {
      await this.cancelBookingAndFreeSlot(tx, bookingId, [
        BookingStatus.AWAITING_PAYMENT,
        BookingStatus.PENDING,
        BookingStatus.CONFIRMED,
      ]);
    }
    const sessionId =
      t.help_session_id ?? (type === 'help_session' ? id : null);
    if (sessionId) {
      const cancelled = await tx.helpSession.updateMany({
        where: { id: sessionId, status: { not: HelpSessionStatus.COMPLETED } },
        data: { status: HelpSessionStatus.CANCELLED },
      });
      if (cancelled.count > 0) {
        const session = await tx.helpSession.findUnique({
          where: { id: sessionId },
          select: { request_id: true },
        });
        if (session) {
          await tx.helpRequest.updateMany({
            where: { id: session.request_id, status: 'in_progress' },
            data: { status: 'cancelled' },
          });
        }
      }
    }
    // Nothing is left to release once everything has been refunded.
    await tx.transaction.update({
      where: { id: t.id },
      data: {
        funds_release_at: null,
        funds_released_at: t.funds_released_at ?? new Date(),
      },
    });
  }

  private async feeReturnedSoFar(
    tx: Tx,
    transactionId: string,
  ): Promise<bigint> {
    const rows = await tx.$queryRaw<{ total: bigint }[]>`
      SELECT COALESCE(SUM(p."amount_minor"), 0)::bigint AS total
      FROM "ledger_postings" p
      JOIN "ledger_accounts" a ON a."id" = p."account_id"
      JOIN "journal_entries" e ON e."id" = p."entry_id"
      WHERE e."transaction_id" = ${transactionId}::uuid AND e."kind" = 'refund' AND a."code" = ${ACCOUNT.COMMISSION}`;
    return rows[0]?.total ?? 0n;
  }

  private async describeRefund(
    refundId: string,
    message?: string,
  ): Promise<RefundOutcome> {
    const refund = await this.prisma.refund.findUniqueOrThrow({
      where: { id: refundId },
      include: { transaction: { select: { status: true } } },
    });
    return {
      refundId: refund.id,
      status: refund.status as RefundStatus,
      amount: minorToNumber(toMinor(refund.amount.toString())),
      transactionStatus: refund.transaction.status,
      message: message ?? refund.failure_reason ?? refund.status,
    };
  }

  // ── Helpers ─────────────────────────────────────────────────────────────────

  private async lockTransaction(tx: Tx, id: string): Promise<TransactionRow> {
    await tx.$queryRaw`SELECT 1 FROM "transactions" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const t = await tx.transaction.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Transaction not found');
    return t as unknown as TransactionRow;
  }

  private async amountOf(transactionId: string) {
    const t = await this.prisma.transaction.findUniqueOrThrow({
      where: { id: transactionId },
      select: { amount: true },
    });
    return t.amount;
  }

  private async pendingEntityIds(entityType: EntityType): Promise<string[]> {
    const rows = await this.prisma.transaction.findMany({
      where: {
        status: TransactionStatus.PENDING,
        metadata: { path: ['entity_type'], equals: entityType },
      },
      select: { metadata: true },
      take: 5000,
    });
    return rows
      .map((row) => entityOf(row.metadata).id)
      .filter((id): id is string => !!id);
  }

  private async cancelBookingAndFreeSlot(
    tx: Tx,
    bookingId: string,
    from: string[],
  ): Promise<boolean> {
    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
      select: { status: true, slot_id: true },
    });
    if (!booking || !from.includes(booking.status)) return false;
    const changed = await tx.booking.updateMany({
      where: { id: bookingId, status: booking.status },
      data: { status: BookingStatus.CANCELLED },
    });
    if (changed.count === 0) return false;
    await tx.$executeRaw`
      UPDATE "availability_slots"
      SET "current_participants" = GREATEST("current_participants" - 1, 0), "is_booked" = false
      WHERE "id" = ${booking.slot_id}::uuid`;
    return true;
  }

  /** Grant what was bought and find who earns from it. */
  private async linkEntity(
    tx: Tx,
    t: TransactionRow,
    type: EntityType,
    id: string,
  ): Promise<{
    instructorId: string;
    purchaseId?: string;
    lateForCancelledItem: boolean;
  }> {
    if (type === 'course') {
      const course = await tx.course.findUnique({
        where: { id },
        select: { instructor_id: true },
      });
      if (!course)
        throw new Error(`Course ${id} not found for transaction ${t.id}`);
      const purchase = await tx.coursePurchase.upsert({
        where: { user_id_course_id: { user_id: t.user_id, course_id: id } },
        create: {
          user_id: t.user_id,
          course_id: id,
          amount_paid: t.amount,
          currency: t.currency,
        },
        update: { access_revoked_at: null, amount_paid: t.amount },
      });
      // A purchase can be linked to one transaction only; free a link left by a refunded payment.
      await tx.transaction.updateMany({
        where: { purchase_id: purchase.id, id: { not: t.id } },
        data: { purchase_id: null },
      });
      return {
        instructorId: course.instructor_id,
        purchaseId: purchase.id,
        lateForCancelledItem: false,
      };
    }

    if (type === 'booking') {
      const booking = await tx.booking.findUnique({
        where: { id },
        select: { instructor_id: true, status: true },
      });
      if (!booking)
        throw new Error(`Booking ${id} not found for transaction ${t.id}`);
      if (booking.status === BookingStatus.AWAITING_PAYMENT) {
        await tx.booking.update({
          where: { id },
          data: { status: BookingStatus.PENDING, price_paid: t.amount },
        });
      }
      return {
        instructorId: booking.instructor_id,
        lateForCancelledItem: booking.status === BookingStatus.CANCELLED,
      };
    }

    const session = await tx.helpSession.findUnique({
      where: { id },
      select: { helper_id: true, status: true },
    });
    if (!session)
      throw new Error(`Help session ${id} not found for transaction ${t.id}`);
    if (session.status === HelpSessionStatus.AWAITING_PAYMENT) {
      await tx.helpSession.update({
        where: { id },
        data: { status: HelpSessionStatus.SCHEDULED },
      });
    }
    return {
      instructorId: session.helper_id,
      lateForCancelledItem: session.status === HelpSessionStatus.CANCELLED,
    };
  }
}
