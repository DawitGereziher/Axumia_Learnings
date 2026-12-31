import { Module } from '@nestjs/common';
import { LearningModule } from '../learning/learning.module';
import { CoursesController } from './courses.controller';
import { CoursesService } from './courses.service';
import { LessonsService } from './lessons.service';
import { EnrollmentService } from './enrollment.service';
import { QaService } from './qa.service';
import { QaController } from './qa.controller';
import { LessonNotesController } from './notes/lesson-notes.controller';
import { LessonNotesService } from './notes/lesson-notes.service';
import { StorageModule } from '../storage/storage.module';
import { ContentModule } from '../content/content.module';
import { CommonModule } from '../common/common.module';
import { FinanceModule } from '../finance/finance.module';
import { IntegrationsModule } from '../integrations/integrations.module';

@Module({
  imports: [
    StorageModule,
    ContentModule,
    CommonModule,
    FinanceModule,
    LearningModule,
    IntegrationsModule,
  ],
  controllers: [CoursesController, LessonNotesController, QaController],
  providers: [
    CoursesService,
    LessonsService,
    EnrollmentService,
    QaService,
    LessonNotesService,
  ],
  exports: [CoursesService, EnrollmentService],
})
export class CoursesModule {}
