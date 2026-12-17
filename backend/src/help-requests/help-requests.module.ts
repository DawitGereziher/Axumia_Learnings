import { Module } from '@nestjs/common';
import { HelpRequestsController } from './help-requests.controller';
import { HelpRequestsService } from './help-requests.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { PaymentsModule } from '../payments/payments.module';
import { FinanceModule } from '../finance/finance.module';
import {
  HelpSessionsProcessor,
  HelpSessionsScheduler,
} from './help-sessions.processor';

@Module({
  imports: [NotificationsModule, PaymentsModule, FinanceModule],
  controllers: [HelpRequestsController],
  providers: [
    HelpRequestsService,
    HelpSessionsProcessor,
    HelpSessionsScheduler,
  ],
  exports: [HelpRequestsService],
})
export class HelpRequestsModule {}
