import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { IntegrationsModule } from '../integrations/integrations.module';
import { LearningModule } from '../learning/learning.module';
import { MasteryModule } from '../mastery/mastery.module';
import { QuizController } from './quiz.controller';
import { QuizService } from './quiz.service';
import { QuizAttemptsService } from './quiz-attempts.service';
import { QtiService } from './qti.service';

// Quiz authoring and attempts. Depends only on Prisma and the shared learning rules
// (lesson gating), so the feature stays removable.
@Module({
  imports: [PrismaModule, LearningModule, IntegrationsModule, MasteryModule],
  controllers: [QuizController],
  providers: [QuizService, QuizAttemptsService, QtiService],
  exports: [QuizAttemptsService],
})
export class QuizModule {}
