import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { LeaderboardController } from './leaderboard.controller';
import { LeaderboardService } from './leaderboard.service';
import { LeaderboardSettings } from './leaderboard.settings';

/** Learner and instructor leaderboards, computed from the existing learning records. */
@Module({
  imports: [PrismaModule],
  controllers: [LeaderboardController],
  providers: [LeaderboardService, LeaderboardSettings],
  exports: [LeaderboardService],
})
export class LeaderboardModule {}
