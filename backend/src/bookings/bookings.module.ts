import { Module, forwardRef } from '@nestjs/common';
import { BookingsController } from './bookings.controller';
import { BookingsService } from './bookings.service';
import { BookingsProcessor, BookingsScheduler } from './bookings.processor';
import { NotificationsModule } from '../notifications/notifications.module';
import { SessionMonitoringModule } from '../session-monitoring/session-monitoring.module';
import { PaymentsModule } from '../payments/payments.module';
import { FinanceModule } from '../finance/finance.module';

@Module({
  imports: [
    NotificationsModule,
    forwardRef(() => SessionMonitoringModule),
    forwardRef(() => PaymentsModule),
    FinanceModule,
  ],
  controllers: [BookingsController],
  providers: [BookingsService, BookingsProcessor, BookingsScheduler],
  exports: [BookingsService],
})
export class BookingsModule {}
