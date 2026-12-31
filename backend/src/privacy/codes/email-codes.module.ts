import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { PrismaModule } from '../../prisma/prisma.module';
import { QUEUE_NOTIFICATIONS } from '../../queue/queue.constants';
import { EmailCodeService } from './email-code.service';

/** Kept apart from PrivacyModule so the finance module can use it without a cycle. */
@Module({
  imports: [
    PrismaModule,
    BullModule.registerQueue({ name: QUEUE_NOTIFICATIONS }),
  ],
  providers: [EmailCodeService],
  exports: [EmailCodeService],
})
export class EmailCodesModule {}
