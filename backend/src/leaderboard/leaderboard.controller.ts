import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DAuthGuard } from '../common/guards/d-auth.guard';
import { Roles } from '../common/decorators/roles.decorator';
import {
  AuthUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { Public } from '../identity/identity.decorators';
import { LeaderboardService } from './leaderboard.service';
import {
  InstructorBoardQueryDto,
  LeaderboardExclusionDto,
  LearnerBoardQueryDto,
  StandingQueryDto,
  UpdateLeaderboardPreferencesDto,
} from './dto/leaderboard.dto';

/** Learner and instructor leaderboards (docs/LEADERBOARD.md). */
@ApiTags('Leaderboards')
@Controller('leaderboards')
export class LeaderboardController {
  constructor(private readonly leaderboards: LeaderboardService) {}

  @Public()
  @Get('learners')
  @ApiOperation({
    summary:
      'Top learners by leaderboard XP for a period, globally or in one course (course boards need access to the course)',
  })
  learners(@Query() q: LearnerBoardQueryDto, @CurrentUser() user?: AuthUser) {
    return this.leaderboards.learners(q.period ?? 'week', user, q.course_id);
  }

  @Public()
  @Get('instructors')
  @ApiOperation({
    summary:
      'Top instructors by teaching points for a period (learner outcomes, sessions, Q&A, weighted by rating)',
  })
  instructors(
    @Query() q: InstructorBoardQueryDto,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.leaderboards.instructors(q.period ?? 'month', user);
  }

  @Get('me')
  @UseGuards(DAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'My learner standing for each period, my teaching standing if I teach, and the courses I can open a board for',
  })
  me(@CurrentUser() user: AuthUser, @Query() q: StandingQueryDto) {
    return this.leaderboards.me(user, q.course_id);
  }

  @Get('preferences')
  @UseGuards(DAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'My leaderboard privacy settings' })
  preferences(@CurrentUser() user: AuthUser) {
    return this.leaderboards.getPreferences(user.id);
  }

  @Put('preferences')
  @UseGuards(DAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Change my leaderboard privacy settings' })
  updatePreferences(
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateLeaderboardPreferencesDto,
  ) {
    return this.leaderboards.updatePreferences(user.id, dto);
  }

  @Put('admin/exclusions/:userId')
  @Roles('admin')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Admin: take someone off every board, with a reason',
  })
  exclude(
    @CurrentUser() user: AuthUser,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: LeaderboardExclusionDto,
  ) {
    return this.leaderboards.exclude(user, userId, dto.reason.trim());
  }

  @Delete('admin/exclusions/:userId')
  @Roles('admin')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Admin: put someone back on the boards' })
  lift(
    @CurrentUser() user: AuthUser,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    return this.leaderboards.lift(user, userId);
  }
}
