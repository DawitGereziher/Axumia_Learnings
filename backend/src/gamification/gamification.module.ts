import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { LeaderboardModule } from '../leaderboard/leaderboard.module';
import { GamificationController } from './gamification.controller';
import { GamificationService } from './gamification.service';

// XP, levels, streaks and badges. Courses, quizzes and bookings import it to award XP on the
// server; the boards themselves live in the leaderboard module.
@Module({
  imports: [PrismaModule, LeaderboardModule],
  controllers: [GamificationController],
  providers: [GamificationService],
  exports: [GamificationService],
})
export class GamificationModule {}
