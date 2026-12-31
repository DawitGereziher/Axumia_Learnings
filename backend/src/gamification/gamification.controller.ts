import { Controller, Get, Post, Body, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { DAuthGuard } from '../common/guards/d-auth.guard';
import { Public } from '../identity/identity.decorators';
import {
  CurrentUser,
  AuthUser,
} from '../common/decorators/current-user.decorator';
import { GamificationService } from './gamification.service';
import { AwardXPDto } from './dto/award-xp.dto';
import { LeaderboardService } from '../leaderboard/leaderboard.service';

@ApiTags('Gamification')
@Controller('gamification')
export class GamificationController {
  constructor(
    private gamification: GamificationService,
    private leaderboards: LeaderboardService,
  ) {}

  // ─── Student: Get my stats ────────────────────────────────────────────────

  @Get('me')
  @UseGuards(DAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Get current user's XP, level, streak, and badges" })
  getMyStats(@CurrentUser() user: AuthUser) {
    return this.gamification.getMyStats(user.id);
  }

  // ─── Public: Leaderboard (older apps) ────────────────────────────────────

  @Public()
  @Get('leaderboard')
  @ApiOperation({
    summary:
      'All-time top learners in the original shape, for older apps; use GET /leaderboards/learners',
    deprecated: true,
  })
  getLeaderboard() {
    return this.leaderboards.legacyAllTime();
  }

  // ─── Student: Award XP for a learning action ─────────────────────────────
  // The server awards XP itself after each event; this route re-checks the same records.

  @Post('award')
  @UseGuards(DAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Award XP for a learning event (re-checked against the database)',
  })
  awardXP(@Body() dto: AwardXPDto, @CurrentUser() user: AuthUser) {
    return this.gamification.awardXP(user.id, dto);
  }
}
