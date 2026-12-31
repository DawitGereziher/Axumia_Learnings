import { Global, Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { FinanceModule } from '../finance/finance.module';
import { StorageModule } from '../storage/storage.module';
import { PrivacySettings } from './privacy.settings';
import { KycVaultService } from './kyc/kyc-vault.service';
import { EmailCodesModule } from './codes/email-codes.module';
import { ConsentService } from './consent/consent.service';
import { AgeGateService } from './age/age-gate.service';
import { ParticipationGuard } from './age/participation.guard';
import { DataExportService } from './export/data-export.service';
import { AccountDeletionService } from './deletion/account-deletion.service';
import { RetentionService } from './retention/retention.service';
import { PrivacyController } from './privacy.controller';
import { PrivacyProcessor, PrivacyScheduler } from './privacy.processor';

/**
 * Personal data protection (phase 7): encrypted KYC, consent, age, export, deletion, retention.
 * Global so @RequireParticipation() works in any feature module.
 */
@Global()
@Module({
  imports: [PrismaModule, EmailCodesModule, FinanceModule, StorageModule],
  controllers: [PrivacyController],
  providers: [
    PrivacySettings,
    KycVaultService,
    ConsentService,
    AgeGateService,
    ParticipationGuard,
    DataExportService,
    AccountDeletionService,
    RetentionService,
    PrivacyProcessor,
    PrivacyScheduler,
  ],
  exports: [
    PrivacySettings,
    KycVaultService,
    ConsentService,
    AgeGateService,
    ParticipationGuard,
  ],
})
export class PrivacyModule {}
