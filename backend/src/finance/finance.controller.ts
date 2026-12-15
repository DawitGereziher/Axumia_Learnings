import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentUser,
  AuthUser,
} from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { Audited } from '../identity/audited.decorator';
import { ReceiptsService } from './receipts/receipts.service';
import { PayoutsService } from './payouts/payouts.service';
import { SettlementService } from './settlement/settlement.service';
import { ReconciliationService } from './reconciliation/reconciliation.service';
import { LedgerService } from './ledger/ledger.service';
import { CouponsService } from './coupons/coupons.service';
import {
  CreateCouponDto,
  PayoutDecisionDto,
  RefundRequestDto,
} from './dto/finance.dto';
import { fromMinor } from './money';
import { PrismaService } from '../prisma/prisma.service';
import { RefundStatus } from '../common/enums';

@ApiTags('Finance')
@ApiBearerAuth()
@Controller('finance')
export class FinanceController {
  constructor(private readonly receipts: ReceiptsService) {}

  @Get('receipts')
  @ApiOperation({ summary: 'My receipts and credit notes' })
  myReceipts(@CurrentUser() user: AuthUser) {
    return this.receipts.listForUser(user.id);
  }

  @Get('receipts/:id')
  @ApiOperation({ summary: 'One of my receipts or credit notes' })
  myReceipt(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.receipts.getForUser(user.id, id);
  }
}

/** Finance back office. Admin routes require MFA through the global guard (phase 2). */
@ApiTags('Admin finance')
@ApiBearerAuth()
@Roles('admin')
@Controller('admin/finance')
export class AdminFinanceController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly payouts: PayoutsService,
    private readonly settlement: SettlementService,
    private readonly reconciliation: ReconciliationService,
    private readonly coupons: CouponsService,
  ) {}

  // ── Ledger ────────────────────────────────────────────────────────────────

  @Get('ledger/accounts')
  @ApiOperation({
    summary: 'Balance of every ledger account (positive = debit)',
  })
  async accounts() {
    const rows = await this.ledger.accountBalances();
    return rows.map((row) => ({
      ...row,
      balance: fromMinor(row.total),
      total: undefined,
    }));
  }

  @Get('ledger/trial-balance')
  @ApiOperation({ summary: 'Sum of all postings per currency; always zero' })
  async trialBalance() {
    const rows = await this.ledger.trialBalance();
    return rows.map((row) => ({
      currency: row.currency,
      total: fromMinor(row.total),
    }));
  }

  @Get('ledger/transactions/:id')
  @ApiOperation({ summary: 'Journal entries of one payment' })
  entriesForTransaction(@Param('id', ParseUUIDPipe) id: string) {
    return this.prisma.journalEntry
      .findMany({
        where: { transaction_id: id },
        include: {
          postings: { include: { account: { select: { code: true } } } },
        },
        orderBy: { entry_number: 'asc' },
      })
      .then((entries) =>
        entries.map((e) => ({
          ...e,
          entry_number: e.entry_number.toString(),
          postings: e.postings.map((p) => ({
            account: p.account.code,
            amount: fromMinor(p.amount_minor),
            currency: p.currency,
          })),
        })),
      );
  }

  @Post('transactions/:id/release')
  @Audited('admin.finance.earnings_released', {
    targetType: 'transaction',
    targetParam: 'id',
  })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Make a payment’s held earnings withdrawable now (dispute resolution)',
  })
  async release(@Param('id', ParseUUIDPipe) id: string) {
    return { released: await this.settlement.releaseNow(id) };
  }

  // ── Payouts ───────────────────────────────────────────────────────────────

  @Get('payouts')
  listPayouts(@Query('status') status?: string) {
    return this.payouts.listForAdmin(status);
  }

  @Post('payouts/:id/decision')
  @Audited('admin.payout.decided', {
    targetType: 'payout',
    targetParam: 'id',
    bodyFields: ['decision'],
  })
  @HttpCode(HttpStatus.OK)
  decide(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: PayoutDecisionDto,
    @CurrentUser() admin: AuthUser,
  ) {
    return this.payouts.decide(id, body.decision, admin.id, body.notes);
  }

  @Get('payouts/:id/destination')
  @Audited('admin.payout.destination_viewed', {
    targetType: 'payout',
    targetParam: 'id',
  })
  @ApiOperation({
    summary: 'Full payout destination, for sending the money (audited)',
  })
  destination(@Param('id', ParseUUIDPipe) id: string) {
    return this.payouts.revealDestination(id);
  }

  // ── Refunds ───────────────────────────────────────────────────────────────

  @Get('refunds')
  listRefunds(@Query('status') status?: string) {
    return this.prisma.refund.findMany({
      where: status ? { status } : undefined,
      orderBy: { created_at: 'desc' },
      take: 500,
    });
  }

  @Post('transactions/:id/refunds')
  @Audited('admin.payment.refunded', {
    targetType: 'transaction',
    targetParam: 'id',
    bodyFields: ['amount'],
  })
  @HttpCode(HttpStatus.OK)
  refund(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: RefundRequestDto,
    @CurrentUser() admin: AuthUser,
  ) {
    return this.settlement.refund({
      transactionId: id,
      amount: body.amount,
      reason: body.reason || 'Refund issued by support',
      requestedBy: admin.id,
    });
  }

  @Post('refunds/:id/retry')
  @Audited('admin.refund.retried', { targetType: 'refund', targetParam: 'id' })
  @HttpCode(HttpStatus.OK)
  retryRefund(@Param('id', ParseUUIDPipe) id: string) {
    return this.settlement.retryRefund(id);
  }

  // ── Reconciliation ────────────────────────────────────────────────────────

  @Get('reconciliation')
  runs() {
    return this.reconciliation.listRuns();
  }

  @Get('reconciliation/:id')
  run(@Param('id', ParseUUIDPipe) id: string) {
    return this.reconciliation.getRun(id);
  }

  @Post('reconciliation')
  @Audited('admin.finance.reconciliation_run')
  @HttpCode(HttpStatus.OK)
  runNow() {
    return this.reconciliation.run('admin');
  }

  // ── Coupons ───────────────────────────────────────────────────────────────

  @Get('coupons')
  listCoupons() {
    return this.coupons.list();
  }

  @Post('coupons')
  @Audited('admin.coupon.created', {
    bodyFields: ['code', 'discount_type', 'discount_value', 'max_uses'],
  })
  createCoupon(@Body() body: CreateCouponDto) {
    return this.coupons.create(body);
  }

  @Patch('coupons/:id/deactivate')
  @Audited('admin.coupon.deactivated', {
    targetType: 'coupon',
    targetParam: 'id',
  })
  deactivateCoupon(@Param('id', ParseUUIDPipe) id: string) {
    return this.coupons.setActive(id, false);
  }

  /** Counts for the admin dashboard. */
  @Get('overview')
  async overview() {
    const [pendingPayouts, failedRefunds, lastRun] = await Promise.all([
      this.prisma.payout.count({
        where: { status: { in: ['pending', 'processing'] } },
      }),
      this.prisma.refund.count({ where: { status: RefundStatus.FAILED } }),
      this.prisma.reconciliationRun.findFirst({
        orderBy: { started_at: 'desc' },
      }),
    ]);
    return { pendingPayouts, failedRefunds, lastReconciliation: lastRun };
  }
}
