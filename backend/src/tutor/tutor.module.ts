import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { TutorService } from './tutor.service';
import { CopilotService } from './copilot.service';
import { CopilotController, TutorController } from './tutor.controller';

/** AI tutor and instructor co-pilot (phase B, docs/AI_TUTOR.md). */
@Module({
  imports: [PrismaModule],
  controllers: [TutorController, CopilotController],
  providers: [TutorService, CopilotService],
  exports: [TutorService],
})
export class TutorModule {}
