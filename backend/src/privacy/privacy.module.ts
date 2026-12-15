import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { PrivacySettings } from './privacy.settings';
import { KycVaultService } from './kyc/kyc-vault.service';

/** Personal data protection (phase 7): encrypted KYC, consent, age, export, deletion, retention. */
@Module({
  imports: [PrismaModule],
  providers: [PrivacySettings, KycVaultService],
  exports: [PrivacySettings, KycVaultService],
})
export class PrivacyModule {}
