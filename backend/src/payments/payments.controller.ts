import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Req,
  Query,
  UseGuards,
  Headers,
  Header,
  HttpCode,
  HttpStatus,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
} from '@nestjs/swagger';
import { DAuthGuard } from '../common/guards/d-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import {
  CurrentUser,
  AuthUser,
} from '../common/decorators/current-user.decorator';
import { PaymentsService } from './payments.service';
import { EarningsReportService } from '../finance/earnings/earnings-report.service';
import { Request } from 'express';
import {
  Public,
  RequireVerifiedEmail,
  RequireMfa,
} from '../identity/identity.decorators';
import { Audited } from '../identity/audited.decorator';
import {
  CheckoutDto,
  PayoutRequestDto,
  RefundRequestDto,
} from '../finance/dto/finance.dto';
import { RequireParticipation } from '../privacy/age/participation.guard';

@ApiTags('Payments')
@Controller('payments')
export class PaymentsController {
  constructor(
    private payments: PaymentsService,
    private earnings: EarningsReportService,
  ) {}

  // ── Initiate checkout ─────────────────────────────────────────────────────────

  @Post('courses/:courseId/checkout')
  @RequireParticipation()
  @RequireVerifiedEmail()
  @ApiBearerAuth()
  @UseGuards(DAuthGuard)
  @ApiOperation({ summary: 'Initiate Chapa checkout for a course purchase' })
  initiateCoursePayment(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @CurrentUser() user: AuthUser,
    @Body() body?: CheckoutDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.payments.initiateCoursePayment(
      user.id,
      courseId,
      user.email,
      user.name,
      {
        couponCode: body?.couponCode,
        idempotencyKey,
      },
    );
  }

  @Post('bookings/:bookingId/checkout')
  @RequireParticipation()
  @RequireVerifiedEmail()
  @ApiBearerAuth()
  @UseGuards(DAuthGuard)
  @ApiOperation({ summary: 'Initiate Chapa checkout for a session booking' })
  initiateBookingPayment(
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
    @CurrentUser() user: AuthUser,
    @Body() body?: CheckoutDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.payments.initiateBookingPayment(
      user.id,
      bookingId,
      user.email,
      user.name,
      {
        idempotencyKey,
      },
    );
  }

  @Post('help-sessions/:sessionId/checkout')
  @RequireParticipation()
  @RequireVerifiedEmail()
  @ApiBearerAuth()
  @UseGuards(DAuthGuard)
  @ApiOperation({
    summary: 'Initiate Chapa checkout for a help session (upfront escrow)',
  })
  initiateHelpSessionPayment(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @CurrentUser() user: AuthUser,
    @Body() body?: CheckoutDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.payments.initiateHelpSessionPayment(
      user.id,
      sessionId,
      user.email,
      user.name,
      {
        idempotencyKey,
      },
    );
  }

  // ── Verify (client-side polling) ──────────────────────────────────────────────

  /**
   * Auth required — prevents anonymous enumeration of tx_refs.
   * Short-circuits Chapa API call if transaction is already paid — rate-limit safe.
   */
  @Get('verify/:tx_ref')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard)
  @ApiOperation({
    summary:
      'Verify payment status by tx_ref (auth required, owned transactions only)',
  })
  verifyPaymentStatus(
    @Param('tx_ref') txRef: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.payments.verifyPaymentStatus(txRef, user.id);
  }

  // ── Webhook — MUST be public (Chapa posts here, no auth token) ───────────────

  /**
   * CRITICAL CONTRACT: This endpoint MUST always return HTTP 200.
   *
   * Chapa retries on any non-200 response, which could cause duplicate payment
   * processing. All errors — including invalid signatures — are caught here and
   * swallowed. The service may throw UnauthorizedException for forged signatures;
   * the try/catch ensures Chapa always receives 200.
   *
   * The `status` field in the response body tells us what happened for observability.
   */
  @Public()
  @Post('webhook/chapa')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '[Webhook] Chapa payment confirmation — always returns 200',
  })
  async chapaWebhook(
    @Req() req: Request,
    @Headers('x-chapa-signature') xSignature?: string,
    @Headers('chapa-signature') chapaSignature?: string,
  ) {
    const rawBuffer = (req as any).rawBody as Buffer | undefined;
    const rawPayload = rawBuffer ?? JSON.stringify(req.body ?? {});
    // Only an HMAC of the body is accepted; Chapa sends it as x-chapa-signature.
    const signature = xSignature || chapaSignature || '';
    try {
      return await this.payments.handleChapaWebhook(rawPayload, signature);
    } catch (_err) {
      // Swallow all errors — never surface a non-200 to Chapa
      return { received: true, status: 'rejected' };
    }
  }

  /**
   * Chapa also calls the callback URL with a GET (`?trx_ref=…&status=…`). Nothing in the query
   * is trusted: the reference is only used to ask Chapa for the payment's real status.
   */
  @Public()
  @Get('webhook/chapa')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '[Webhook] Chapa callback (GET) — confirms with Chapa, always 200',
  })
  async chapaCallback(
    @Query('trx_ref') trxRef?: string,
    @Query('tx_ref') txRef?: string,
  ) {
    try {
      return await this.payments.confirmByReference(trxRef || txRef || '');
    } catch (_err) {
      return { received: true, status: 'rejected' };
    }
  }

  // ── Transaction history ───────────────────────────────────────────────────────

  @Get('transactions')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard)
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiOperation({
    summary: 'Get my transaction history (paginated, metadata redacted)',
  })
  myTransactions(
    @CurrentUser() user: AuthUser,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.payments.getMyTransactions(user.id, page, limit);
  }

  // ── Instructor earnings & payouts ─────────────────────────────────────────────

  @Get('instructor/earnings')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard)
  @ApiOperation({
    summary:
      '[Instructor] Earnings from the ledger: sold, refunded, commission, held, available, payouts',
  })
  getInstructorEarnings(@CurrentUser() user: AuthUser) {
    return this.payments.getInstructorEarnings(user.id);
  }

  @Get('instructor/earnings/report')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard)
  @ApiOperation({
    summary:
      '[Instructor] Earnings by month and by course, and held money by the day it is released (default: the last 12 months)',
  })
  @ApiQuery({ name: 'from', required: false })
  @ApiQuery({ name: 'to', required: false })
  @ApiQuery({
    name: 'tz',
    required: false,
    description:
      'IANA time zone for months and days; default Africa/Addis_Ababa',
  })
  earningsReport(
    @CurrentUser() user: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('tz') tz?: string,
  ) {
    return this.earnings.report(user.id, { from, to, tz });
  }

  @Get('instructor/earnings/statement.csv')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard)
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header(
    'Content-Disposition',
    'attachment; filename="axumia-earnings-statement.csv"',
  )
  @Header('Cache-Control', 'no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOperation({
    summary:
      '[Instructor] One year of sales, refunds, fees and payouts with tax withheld, as CSV',
  })
  @ApiQuery({ name: 'year', required: true })
  @ApiQuery({ name: 'tz', required: false })
  earningsStatement(
    @CurrentUser() user: AuthUser,
    @Query('year') year: string,
    @Query('tz') tz?: string,
  ) {
    return this.earnings.statementCsv(user.id, Number(year), tz);
  }

  @Post('instructor/payout-request')
  @RequireParticipation()
  @Audited('payout.requested', { bodyFields: ['amount'] })
  @RequireMfa()
  @ApiBearerAuth()
  @UseGuards(DAuthGuard)
  @ApiOperation({
    summary: '[Instructor] Submit payout request for available balance',
  })
  requestInstructorPayout(
    @CurrentUser() user: AuthUser,
    @Body() body: PayoutRequestDto,
  ) {
    return this.payments.requestInstructorPayout(user.id, body);
  }

  // ── Admin-only: system cleanup ────────────────────────────────────────────────

  /**
   * Admin-only — soft-marks stale pending transactions as 'abandoned'.
   * Never hard-deletes — preserves audit trail.
   * Ideally triggered by a BullMQ scheduled cron rather than HTTP.
   */
  @Post('admin/cleanup-abandoned')
  @Audited('admin.payments.cleanup_abandoned')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('admin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      '[Admin] Soft-mark stale pending transactions as abandoned (audit-safe)',
  })
  cleanupAbandoned() {
    return this.payments.cleanupAbandonedTransactions();
  }

  @Post('admin/refund/:tx_ref')
  @Audited('admin.payment.refunded', {
    targetType: 'transaction',
    targetParam: 'tx_ref',
  })
  @ApiBearerAuth()
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('admin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      '[Admin] Issue full or partial refund via Chapa — marks transaction as refunded, cancels booking/session',
  })
  refundTransaction(
    @Param('tx_ref') txRef: string,
    @CurrentUser() user: AuthUser,
    @Body() body?: RefundRequestDto,
  ) {
    return this.payments.refundTransaction(
      txRef,
      user.id,
      body?.amount,
      body?.reason,
    );
  }
}
