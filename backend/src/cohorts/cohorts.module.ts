import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NotificationsInboxModule } from '../notifications/inbox/notifications-inbox.module';
import { CohortsService } from './cohorts.service';
import { CohortsController } from './cohorts.controller';

/** Cohorts, live classes, study groups, peer review and group challenges (phase E, docs/COHORTS.md). */
@Module({
  imports: [PrismaModule, NotificationsInboxModule],
  controllers: [CohortsController],
  providers: [CohortsService],
})
export class CohortsModule {}
