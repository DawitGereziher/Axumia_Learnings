import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { CourseVersionsService } from './course-versions.service';
import { LearningGateService } from './learning-gate.service';

/** Shared learning rules: quiz gating and curriculum versions (phase 4). */
@Module({
  imports: [PrismaModule],
  providers: [CourseVersionsService, LearningGateService],
  exports: [CourseVersionsService, LearningGateService],
})
export class LearningModule {}
