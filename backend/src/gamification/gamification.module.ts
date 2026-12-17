import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { GamificationController } from './gamification.controller';
import { GamificationService } from './gamification.service';

// Self-contained gamification module.
// Only imports PrismaModule. Courses, quizzes and bookings import it to award XP on the server.
@Module({
  imports: [PrismaModule],
  controllers: [GamificationController],
  providers: [GamificationService],
  exports: [GamificationService],
})
export class GamificationModule {}
