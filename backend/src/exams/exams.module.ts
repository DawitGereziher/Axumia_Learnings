import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { MasteryModule } from '../mastery/mastery.module';
import { ExamsService } from './exams.service';
import { ExamsController } from './exams.controller';

/** Grade 12 mock exams, score prediction and study plans (phase C, docs/EXAMS.md). */
@Module({
  imports: [PrismaModule, MasteryModule],
  controllers: [ExamsController],
  providers: [ExamsService],
})
export class ExamsModule {}
