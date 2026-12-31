import { Module } from '@nestjs/common';
import { PrivacyModule } from '../privacy/privacy.module';
import { MulterModule } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { UsersController } from './users.controller';
import { InstructorOnboardingService } from './onboarding/instructor-onboarding.service';
import { AccountSessionsService } from './sessions/account-sessions.service';
import { UsersService } from './users.service';
import { StorageModule } from '../storage/storage.module';
import { AdminModule } from '../admin/admin.module';

@Module({
  imports: [
    StorageModule,
    PrivacyModule,
    AdminModule,
    // Avatar uploads held in memory (max 5 MB), not written to disk
    MulterModule.register({ storage: memoryStorage() }),
  ],
  controllers: [UsersController],
  providers: [
    UsersService,
    AccountSessionsService,
    InstructorOnboardingService,
  ],
  exports: [UsersService],
})
export class UsersModule {}
