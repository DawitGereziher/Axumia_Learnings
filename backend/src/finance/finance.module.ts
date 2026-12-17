import { Module } from '@nestjs/common';
import {
  FinanceController,
  AdminFinanceController,
} from './finance.controller';
import { FinanceSettings } from './finance.settings';
import { LedgerService } from './ledger/ledger.service';
import { ReceiptsService } from './receipts/receipts.service';
import { CouponsService } from './coupons/coupons.service';
import { SettlementService } from './settlement/settlement.service';
import { PayoutsService } from './payouts/payouts.service';
import { ReconciliationService } from './reconciliation/reconciliation.service';
import { ChapaService } from './gateway/chapa.service';
import { PaymentGatewayService } from './gateway/payment-gateway.service';
import { FinanceProcessor } from './finance.processor';
import { FinanceScheduler } from './finance.scheduler';
import { EmailCodesModule } from '../privacy/codes/email-codes.module';

/**
 * Money: ledger, settlement, refunds, coupons, payouts, receipts and reconciliation.
 * Nothing outside this module writes ledger rows. See docs/phases/PHASE_3.md.
 */
@Module({
  imports: [EmailCodesModule],
  controllers: [FinanceController, AdminFinanceController],
  providers: [
    FinanceSettings,
    LedgerService,
    ReceiptsService,
    CouponsService,
    SettlementService,
    PayoutsService,
    ReconciliationService,
    ChapaService,
    PaymentGatewayService,
    FinanceProcessor,
    FinanceScheduler,
  ],
  exports: [
    FinanceSettings,
    LedgerService,
    CouponsService,
    SettlementService,
    PayoutsService,
    PaymentGatewayService,
    ChapaService,
  ],
})
export class FinanceModule {}
