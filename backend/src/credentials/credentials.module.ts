import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { CertificatesModule } from '../certificates/certificates.module';
import { CredentialsService } from './credentials.service';
import { JobsService } from './jobs.service';
import { BadgesController, JobsController } from './credentials.controller';

/** Skill and exam badges, skills profiles, jobs and supervised exams (phase F, docs/CREDENTIALS.md). */
@Module({
  imports: [PrismaModule, CertificatesModule],
  controllers: [BadgesController, JobsController],
  providers: [CredentialsService, JobsService],
})
export class CredentialsModule {}
