import { Module } from '@nestjs/common';
import { PrivacyModule } from '../privacy/privacy.module';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { PrismaModule } from '../prisma/prisma.module';
import { StorageModule } from '../storage/storage.module';
import { FinanceModule } from '../finance/finance.module';
import { CoursesModule } from '../courses/courses.module';

@Module({
  imports: [
    PrismaModule,
    StorageModule,
    FinanceModule,
    PrivacyModule,
    CoursesModule,
    // Queues come from the global QueueModule; AdminService reads every one in ALL_QUEUES.
  ],
  controllers: [AdminController],
  providers: [AdminService],
  exports: [AdminService],
})
export class AdminModule {}
