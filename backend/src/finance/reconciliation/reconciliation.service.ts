import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  RefundStatus,
  SETTLED_TRANSACTION_STATUSES,
  TransactionStatus,
} from '../../common/enums';
import { FinanceSettings } from '../finance.settings';
import { LedgerService } from '../ledger/ledger.service';
import { PaymentGatewayService } from '../gateway/payment-gateway.service';
import { interpretChapaVerification } from '../gateway/chapa-verification';
import { SettlementService } from '../settlement/settlement.service';
import { ACCOUNT } from '../finance.constants';
import { fromMinor, toMinor } from '../money';

type Severity = 'info' | 'warning' | 'critical';

interface Finding {
  check: string;
  severity: Severity;
  transactionId?: string | null;
  instructorId?: string | null;
  details: Record<string, unknown>;
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * Daily reconciliation: the ledger must balance and agree with our payments, and our payments
 * must agree with Chapa. Payments Chapa took but we never settled (a lost webhook) are settled
 * here and reported; everything else is written down for a person to look at.
 */
@Injectable()
export class ReconciliationService {
  private readonly logger = new Logger(ReconciliationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly gateway: PaymentGatewayService,
    private readonly settlement: SettlementService,
    private readonly settings: FinanceSettings,
  ) {}

  async run(trigger: 'schedule' | 'admin', now = new Date()) {
    const windowEnd = now;
    const windowStart = new Date(
      now.getTime() - this.settings.number('RECONCILIATION_WINDOW_DAYS') * DAY,
    );
    const run = await this.prisma.reconciliationRun.create({
      data: { trigger, window_start: windowStart, window_end: windowEnd },
    });

    try {
      const findings: Finding[] = [];
      findings.push(...(await this.checkLedgerBalances()));
      findings.push(...(await this.checkSalesMatchPayments()));
      const gateway = await this.checkAgainstGateway(windowStart, windowEnd);
      findings.push(...gateway.findings);
      findings.push(...(await this.checkStaleRefunds(now)));
      findings.push(...(await this.checkNegativeBalances()));

      if (findings.length) {
        await this.prisma.reconciliationItem.createMany({
          data: findings.map((f) => ({
            run_id: run.id,
            check: f.check,
            severity: f.severity,
            transaction_id: f.transactionId ?? null,
            instructor_id: f.instructorId ?? null,
            details: f.details as Prisma.InputJsonValue,
          })),
        });
      }
      const summary = {
        items: findings.length,
        critical: findings.filter((f) => f.severity === 'critical').length,
        warnings: findings.filter((f) => f.severity === 'warning').length,
        gatewayChecked: gateway.checked,
        settledFromGateway: findings.filter(
          (f) => f.check === 'settled_from_gateway',
        ).length,
      };
      const finished = await this.prisma.reconciliationRun.update({
        where: { id: run.id },
        data: { status: 'completed', summary, finished_at: new Date() },
      });
      if (summary.critical) {
        this.logger.error(
          `Reconciliation ${run.id}: ${summary.critical} critical item(s)`,
        );
      } else {
        this.logger.log(`Reconciliation ${run.id}: ${summary.items} item(s)`);
      }
      return finished;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await this.prisma.reconciliationRun.update({
        where: { id: run.id },
        data: {
          status: 'failed',
          error: message.slice(0, 1000),
          finished_at: new Date(),
        },
      });
      this.logger.error(`Reconciliation ${run.id} failed: ${message}`);
      throw err;
    }
  }

  async listRuns(limit = 30) {
    return this.prisma.reconciliationRun.findMany({
      orderBy: { started_at: 'desc' },
      take: limit,
    });
  }

  async getRun(id: string) {
    return this.prisma.reconciliationRun.findUnique({
      where: { id },
      include: {
        items: { orderBy: [{ severity: 'asc' }, { created_at: 'asc' }] },
      },
    });
  }

  // ── Checks ──────────────────────────────────────────────────────────────────

  private async checkLedgerBalances(): Promise<Finding[]> {
    const totals = await this.ledger.trialBalance();
    return totals
      .filter((row) => row.total !== 0n)
      .map((row) => ({
        check: 'ledger_balance',
        severity: 'critical' as const,
        details: { currency: row.currency, off_by: fromMinor(row.total) },
      }));
  }

  private async checkSalesMatchPayments(): Promise<Finding[]> {
    const findings: Finding[] = [];
    const missing = await this.prisma.$queryRaw<
      { id: string; amount: string; instructor_id: string | null }[]
    >`
      SELECT t."id", t."amount"::text AS amount, t."instructor_id"
      FROM "transactions" t
      WHERE t."status" IN ('paid', 'partially_refunded', 'refunded') AND t."amount" > 0
        AND NOT EXISTS (SELECT 1 FROM "journal_entries" e WHERE e."idempotency_key" = 'sale:' || t."id")
      LIMIT 500`;
    for (const row of missing) {
      findings.push({
        check: 'missing_sale_entry',
        severity: 'critical',
        transactionId: row.id,
        instructorId: row.instructor_id,
        details: { amount: row.amount },
      });
    }

    const mismatched = await this.prisma.$queryRaw<
      {
        id: string;
        status: string | null;
        amount: string | null;
        posted: bigint;
      }[]
    >`
      SELECT e."transaction_id" AS id, t."status", t."amount"::text AS amount, p."amount_minor" AS posted
      FROM "journal_entries" e
      JOIN "ledger_postings" p ON p."entry_id" = e."id"
      JOIN "ledger_accounts" a ON a."id" = p."account_id" AND a."code" = ${ACCOUNT.GATEWAY}
      LEFT JOIN "transactions" t ON t."id" = e."transaction_id"
      WHERE e."kind" = 'sale'
      LIMIT 100000`;
    for (const row of mismatched) {
      const settled =
        row.status !== null &&
        SETTLED_TRANSACTION_STATUSES.includes(row.status);
      if (!settled) {
        findings.push({
          check: 'orphan_sale_entry',
          severity: 'critical',
          transactionId: row.id,
          details: {
            transaction_status: row.status ?? 'missing',
            posted: fromMinor(row.posted),
          },
        });
      } else if (row.amount !== null && toMinor(row.amount) !== row.posted) {
        findings.push({
          check: 'sale_amount_mismatch',
          severity: 'critical',
          transactionId: row.id,
          details: { amount: row.amount, posted: fromMinor(row.posted) },
        });
      }
    }
    return findings;
  }

  private async checkAgainstGateway(
    from: Date,
    to: Date,
  ): Promise<{ findings: Finding[]; checked: number }> {
    if (this.gateway.isMock()) return { findings: [], checked: 0 };
    const cap = this.settings.number('RECONCILIATION_MAX_GATEWAY_CALLS');
    const candidates = await this.prisma.transaction.findMany({
      where: {
        provider: 'chapa',
        provider_tx_ref: { not: null },
        created_at: { gte: from, lte: to },
        status: {
          in: [
            TransactionStatus.PENDING,
            TransactionStatus.ABANDONED,
            TransactionStatus.FAILED,
            TransactionStatus.PAID,
            TransactionStatus.PARTIALLY_REFUNDED,
          ],
        },
      },
      orderBy: { created_at: 'asc' },
      take: cap,
    });

    const findings: Finding[] = [];
    let checked = 0;
    for (const t of candidates) {
      let response: { status?: string; data?: Record<string, unknown> | null };
      try {
        response = await this.gateway.chapa.verifyTransaction(
          t.provider_tx_ref!,
        );
      } catch (err) {
        const message = (err as Error).message;
        // Chapa answers 404/400 for references nobody paid; only report it for settled payments.
        if (SETTLED_TRANSACTION_STATUSES.includes(t.status)) {
          findings.push({
            check: 'gateway_unreachable',
            severity: 'warning',
            transactionId: t.id,
            details: { error: message.slice(0, 200) },
          });
        }
        continue;
      } finally {
        checked += 1;
      }
      const verdict = interpretChapaVerification(response, {
        txRef: t.provider_tx_ref!,
        amount: t.amount,
        currency: t.currency,
      });
      const settled = SETTLED_TRANSACTION_STATUSES.includes(t.status);

      if (verdict.outcome === 'success' && !settled) {
        const result = await this.settlement.settle(t.id, {
          reference: verdict.reference,
        });
        findings.push({
          check: 'settled_from_gateway',
          severity: 'warning',
          transactionId: t.id,
          details: { previous_status: t.status, settled: result.settled },
        });
      } else if (verdict.outcome === 'success' && verdict.overpaidMinor > 0n) {
        findings.push({
          check: 'overpayment',
          severity: 'warning',
          transactionId: t.id,
          details: { overpaid: fromMinor(verdict.overpaidMinor) },
        });
      } else if (verdict.outcome !== 'success' && settled) {
        findings.push({
          check: 'gateway_mismatch',
          severity: 'critical',
          transactionId: t.id,
          details: {
            our_status: t.status,
            gateway: verdict.outcome,
            reason: 'reason' in verdict ? verdict.reason : '',
          },
        });
      } else if (verdict.outcome === 'mismatch') {
        findings.push({
          check: 'gateway_mismatch',
          severity: 'warning',
          transactionId: t.id,
          details: { our_status: t.status, reason: verdict.reason },
        });
      }
    }
    return { findings, checked };
  }

  private async checkStaleRefunds(now: Date): Promise<Finding[]> {
    const stale = await this.prisma.refund.findMany({
      where: {
        OR: [
          { status: RefundStatus.FAILED },
          {
            status: RefundStatus.PENDING,
            created_at: { lt: new Date(now.getTime() - DAY) },
          },
        ],
      },
      take: 500,
    });
    return stale.map((r) => ({
      check: 'stale_refund',
      severity: 'warning' as const,
      transactionId: r.transaction_id,
      details: {
        refund_id: r.id,
        status: r.status,
        amount: r.amount.toString(),
        reason: r.failure_reason ?? null,
      },
    }));
  }

  private async checkNegativeBalances(): Promise<Finding[]> {
    const rows = await this.prisma.$queryRaw<
      { instructor_id: string; total: bigint }[]
    >`
      SELECT a."instructor_id", COALESCE(SUM(p."amount_minor"), 0)::bigint AS total
      FROM "ledger_accounts" a JOIN "ledger_postings" p ON p."account_id" = a."id"
      WHERE a."code" LIKE 'LIABILITY:INSTRUCTOR_AVAILABLE:%'
      GROUP BY a."instructor_id"
      HAVING SUM(p."amount_minor") > 0`;
    return rows.map((row) => ({
      check: 'negative_balance',
      severity: 'warning' as const,
      instructorId: row.instructor_id,
      details: { owed_to_platform: fromMinor(row.total) },
    }));
  }
}
