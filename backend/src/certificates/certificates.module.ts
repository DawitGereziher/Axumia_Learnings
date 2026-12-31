import { Module } from '@nestjs/common';
import {
  CertificatesController,
  CredentialsController,
} from './certificates.controller';
import { CertificatesService } from './certificates.service';
import { CredentialSignerService } from './credential-signer.service';
import { PrismaModule } from '../prisma/prisma.module';
import { IntegrationsModule } from '../integrations/integrations.module';
import { LearningModule } from '../learning/learning.module';

@Module({
  imports: [PrismaModule, LearningModule, IntegrationsModule],
  controllers: [CertificatesController, CredentialsController],
  providers: [CertificatesService, CredentialSignerService],
  exports: [CertificatesService, CredentialSignerService],
})
export class CertificatesModule {}
