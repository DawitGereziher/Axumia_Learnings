import { Module } from '@nestjs/common';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { FinanceModule } from '../finance/finance.module';
import { EarningsReportService } from '../finance/earnings/earnings-report.service';

@Module({
  imports: [FinanceModule],
  controllers: [PaymentsController],
  providers: [PaymentsService, EarningsReportService],
  exports: [PaymentsService],
})
export class PaymentsModule {}
