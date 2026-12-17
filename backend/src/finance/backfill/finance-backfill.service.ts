import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { LedgerService } from '../ledger/ledger.service';
import { PayoutsService } from '../payouts/payouts.service';
import { FinanceSettings } from '../finance.settings';
import { ACCOUNT, EntryKind } from '../finance.constants';
import { fromMinor, percentOf, toMinor } from '../money';
import {
  BookingStatus,
  HelpSessionStatus,
  PayoutStatus,
  TransactionStatus,
} from '../../common/enums';

export interface BackfillReport {
  dryRun: boolean;
  sales: number;
  releases: number;
  refunds: number;
  payoutRequests: number;
  payoutsPaid: number;
  destinationsSealed: number;
  skipped: { transactionId: string; reason: string }[];
}

const DAY = 24 * 60 * 60 * 1000;
/** Monitoring flags that hold a booking's earnings until an admin clears them. */
const BLOCKING_FLAGS = ['early_end', 'no_start'];

/**
 * One-off: brings payments and payouts made before phase 3 into the ledger, so balances,
 * earnings and reconciliation cover the whole history. Safe to run more than once: every
 * entry uses the same idempotency key that live code uses, so nothing is posted twice.
 *
 *   npm run build && npm run finance:backfill            # report only
 *   npm run build && npm run finance:backfill -- --apply # write
 */
@Injectable()
export class FinanceBackfillService {
  private readonly logger = new Logger(FinanceBackfillService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly payouts: PayoutsService,
    private readonly settings: FinanceSettings,
  ) {}

  async run(opts: { apply: boolean; now?: Date }): Promise<BackfillReport> {
    const now = opts.now ?? new Date();
    const report: BackfillReport = {
      dryRun: !opts.apply,
      sales: 0,
      releases: 0,
      refunds: 0,
      payoutRequests: 0,
      payoutsPaid: 0,
      destinationsSealed: 0,
      skipped: [],
    };

    const settled = await this.prisma.transaction.findMany({
      where: {
        status: {
          in: [
            TransactionStatus.PAID,
            TransactionStatus.PARTIALLY_REFUNDED,
            TransactionStatus.REFUNDED,
          ],
        },
        amount: { gt: 0 },
      },
      orderBy: { created_at: 'asc' },
    });

    for (const t of settled) {
      if (await this.ledger.hasEntry(`sale:${t.id}`)) continue;
      const meta = (t.metadata ?? {}) as Record<string, unknown>;
      const type = typeof meta.entity_type === 'string' ? meta.entity_type : '';
      const entityId = typeof meta.entity_id === 'string' ? meta.entity_id : '';
      const resolved = await this.resolve(type, entityId, now, t.created_at);
      if (!resolved) {
        report.skipped.push({
          transactionId: t.id,
          reason: `no ${type || 'item'} found for this payment`,
        });
        continue;
      }

      const gross = toMinor(t.amount.toString());
      const recordedFee = toMinor(t.platform_fee.toString());
      const fee =
        recordedFee > 0n && recordedFee <= gross
          ? recordedFee
          : percentOf(gross, this.settings.commissionPercent);
      const share = gross - fee;
      const refunded = t.status === TransactionStatus.REFUNDED;
      const release = !refunded && resolved.releaseNow;

      report.sales++;
      if (refunded) report.refunds++;
      if (release) report.releases++;
      if (!opts.apply) continue;

      const instructorId = resolved.instructorId;
      await this.prisma.$transaction(async (tx) => {
        const occurredAt = t.paid_at ?? t.created_at;
        await this.ledger.post(tx, {
          kind: EntryKind.SALE,
          idempotencyKey: `sale:${t.id}`,
          description: `Payment ${t.provider_tx_ref ?? t.id} (recorded from history)`,
          currency: t.currency,
          transactionId: t.id,
          instructorId,
          occurredAt,
          lines: [
            { account: ACCOUNT.GATEWAY, amount: gross },
            { account: ACCOUNT.COMMISSION, amount: -fee },
            { account: ACCOUNT.instructorHeld(instructorId), amount: -share },
          ],
        });
        if (refunded) {
          await this.ledger.post(tx, {
            kind: EntryKind.REFUND,
            idempotencyKey: `history-refund:${t.id}`,
            description: `Refund of payment ${t.provider_tx_ref ?? t.id} (recorded from history)`,
            currency: t.currency,
            transactionId: t.id,
            instructorId,
            occurredAt: t.updated_at,
            lines: [
              { account: ACCOUNT.COMMISSION, amount: fee },
              { account: ACCOUNT.instructorHeld(instructorId), amount: share },
              { account: ACCOUNT.GATEWAY, amount: -gross },
            ],
          });
        }
        if (release) {
          await this.ledger.post(tx, {
            kind: EntryKind.RELEASE,
            idempotencyKey: `release:${t.id}`,
            description: `Earnings available from payment ${t.provider_tx_ref ?? t.id} (recorded from history)`,
            currency: t.currency,
            transactionId: t.id,
            instructorId,
            occurredAt: now,
            lines: [
              { account: ACCOUNT.instructorHeld(instructorId), amount: share },
              {
                account: ACCOUNT.instructorAvailable(instructorId),
                amount: -share,
              },
            ],
          });
        }
        await tx.transaction.update({
          where: { id: t.id },
          data: {
            instructor_id: instructorId,
            paid_at: t.paid_at ?? t.created_at,
            list_price: t.list_price ?? t.amount,
            platform_fee: fee === recordedFee ? undefined : fromMinor(fee),
            refunded_amount: refunded ? t.amount : undefined,
            funds_release_at: refunded ? null : (resolved.releaseAt ?? null),
            funds_released_at: release ? now : null,
          },
        });
      });
    }

    await this.backfillPayouts(report, opts.apply);
    return report;
  }

  private async backfillPayouts(report: BackfillReport, apply: boolean) {
    const payouts = await this.prisma.payout.findMany({
      orderBy: { created_at: 'asc' },
    });
    for (const p of payouts) {
      if (!p.destination_encrypted && p.account_details) {
        report.destinationsSealed++;
        if (apply) {
          const sealed = this.payouts.sealLegacyDestination(
            p.method,
            p.account_details,
          );
          await this.prisma.payout.update({
            where: { id: p.id },
            data: { ...sealed, account_details: null },
          });
        }
      }

      const live = [
        PayoutStatus.PENDING,
        PayoutStatus.PROCESSING,
        PayoutStatus.PAID,
      ] as string[];
      if (!live.includes(p.status)) continue;
      if (await this.ledger.hasEntry(`payout:${p.id}:request`)) continue;
      const amount = toMinor(p.amount.toString());
      report.payoutRequests++;
      if (p.status === PayoutStatus.PAID) report.payoutsPaid++;
      if (!apply) continue;

      await this.prisma.$transaction(async (tx) => {
        await this.ledger.post(tx, {
          kind: EntryKind.PAYOUT_REQUEST,
          idempotencyKey: `payout:${p.id}:request`,
          description: 'Payout requested (recorded from history)',
          payoutId: p.id,
          instructorId: p.instructor_id,
          occurredAt: p.created_at,
          lines: [
            { account: ACCOUNT.instructorAvailable(p.instructor_id), amount },
            {
              account: ACCOUNT.payoutInFlight(p.instructor_id),
              amount: -amount,
            },
          ],
        });
        if (p.status === PayoutStatus.PAID) {
          await this.ledger.post(tx, {
            kind: EntryKind.PAYOUT_PAID,
            idempotencyKey: `payout:${p.id}:paid`,
            description: 'Payout sent (recorded from history)',
            payoutId: p.id,
            instructorId: p.instructor_id,
            occurredAt: p.paid_at ?? p.updated_at,
            lines: [
              { account: ACCOUNT.payoutInFlight(p.instructor_id), amount },
              { account: ACCOUNT.GATEWAY, amount: -amount },
            ],
          });
        }
        if (p.net_amount === null) {
          await tx.payout.update({
            where: { id: p.id },
            data: { net_amount: p.amount },
          });
        }
      });
    }
  }

  /** Who earns from a payment, and whether its hold has already ended. */
  private async resolve(
    type: string,
    id: string,
    now: Date,
    paidAt: Date,
  ): Promise<{
    instructorId: string;
    releaseNow: boolean;
    releaseAt?: Date;
  } | null> {
    if (!id) return null;
    if (type === 'course') {
      const course = await this.prisma.course.findUnique({
        where: { id },
        select: { instructor_id: true },
      });
      if (!course) return null;
      const releaseAt = new Date(
        paidAt.getTime() +
          this.settings.number('FINANCE_COURSE_HOLD_DAYS') * DAY,
      );
      return {
        instructorId: course.instructor_id,
        releaseNow: releaseAt <= now,
        releaseAt,
      };
    }
    if (type === 'booking') {
      const booking = await this.prisma.booking.findUnique({
        where: { id },
        select: { instructor_id: true, status: true, session_flag: true },
      });
      if (!booking) return null;
      const done =
        booking.status === BookingStatus.COMPLETED &&
        !BLOCKING_FLAGS.includes(booking.session_flag ?? '');
      return {
        instructorId: booking.instructor_id,
        releaseNow: done,
        releaseAt: done ? now : undefined,
      };
    }
    if (type === 'help_session') {
      const session = await this.prisma.helpSession.findUnique({
        where: { id },
        select: { helper_id: true, status: true },
      });
      if (!session) return null;
      const done = session.status === HelpSessionStatus.COMPLETED;
      return {
        instructorId: session.helper_id,
        releaseNow: done,
        releaseAt: done ? now : undefined,
      };
    }
    return null;
  }
}
