import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import {
  MasteryController,
  PracticeController,
  QuestionBanksController,
  SkillsController,
} from './mastery.controller';
import { SkillsService } from './skills.service';
import { MasteryService } from './mastery.service';
import { PracticeService } from './practice.service';
import { QuestionBanksService } from './question-banks.service';

// Phase A: skills map, learning events, mastery, practice and placement (docs/MASTERY.md).
// Depends only on Prisma, so quizzes and lessons can feed it without a cycle.
@Module({
  imports: [PrismaModule],
  controllers: [
    SkillsController,
    MasteryController,
    PracticeController,
    QuestionBanksController,
  ],
  providers: [
    SkillsService,
    MasteryService,
    PracticeService,
    QuestionBanksService,
  ],
  exports: [
    SkillsService,
    MasteryService,
    PracticeService,
    QuestionBanksService,
  ],
})
export class MasteryModule {}
