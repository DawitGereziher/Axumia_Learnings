import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsIn,
  IsInt,
  IsISO8601,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Roles } from '../common/decorators/roles.decorator';
import {
  AuthUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { Audited } from '../identity/audited.decorator';
import { CohortsService } from './cohorts.service';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

class WeekDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(104) week!: number;
  @IsString() @Length(1, 160) title!: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID('4', { each: true })
  lesson_ids?: string[];
}

class CohortDto {
  @IsUUID() course_id!: string;
  @IsString() @Length(2, 120) name!: string;
  @Matches(DATE) starts_on!: string;
  @Matches(DATE) ends_on!: string;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2)
  @Max(1000)
  capacity?: number;
  @IsOptional() @IsIn(['draft', 'open', 'running', 'finished']) status?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(104)
  @ValidateNested({ each: true })
  @Type(() => WeekDto)
  schedule?: WeekDto[];
}

class CohortUpdateDto {
  @IsOptional() @IsString() @Length(2, 120) name?: string;
  @IsOptional() @Matches(DATE) starts_on?: string;
  @IsOptional() @Matches(DATE) ends_on?: string;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2)
  @Max(1000)
  capacity?: number;
  @IsOptional() @IsIn(['draft', 'open', 'running', 'finished']) status?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(104)
  @ValidateNested({ each: true })
  @Type(() => WeekDto)
  schedule?: WeekDto[];
}

class MemberDto {
  @IsEmail() @MaxLength(200) email!: string;
  @IsOptional() @IsIn(['learner', 'mentor']) role?: 'learner' | 'mentor';
}

class JoinDto {
  @IsOptional() @IsUUID() cohort_id?: string;
  @IsOptional() @IsString() @Length(4, 16) join_code?: string;
}

class ClassDto {
  @IsString() @Length(2, 160) title!: string;
  @IsISO8601() starts_at!: string;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(10)
  @Max(480)
  duration_min?: number;
  @IsOptional() @IsString() @MaxLength(500) meeting_link?: string;
}

class ClassUpdateDto {
  @IsOptional() @IsString() @Length(2, 160) title?: string;
  @IsOptional() @IsISO8601() starts_at?: string;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(10)
  @Max(480)
  duration_min?: number;
  @IsOptional() @IsString() @MaxLength(500) meeting_link?: string | null;
  @IsOptional() @IsString() @MaxLength(500) recording_url?: string | null;
  @IsOptional() @IsIn(['scheduled', 'cancelled']) status?: string;
}

class GroupsDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(2) @Max(12) size?: number;
}

class PostDto {
  @IsString() @Length(1, 2000) body!: string;
}

class CriterionDto {
  @IsString() @Length(1, 120) criterion!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(100) max!: number;
}

class AssignmentDto {
  @IsString() @Length(2, 160) title!: string;
  @IsString() @Length(10, 4000) instructions!: string;
  @IsISO8601() due_at!: string;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  reviews_per_submission?: number;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => CriterionDto)
  rubric!: CriterionDto[];
}

class SubmissionDto {
  @IsString() @Length(20, 10000) body!: string;
}

class ReviewDto {
  @IsObject() scores!: Record<string, unknown>;
  @IsOptional() @IsString() @MaxLength(2000) comment?: string;
}

class ChallengeDto {
  @IsString() @Length(2, 160) title!: string;
  @IsIn(['practice_answers', 'lessons_completed']) goal!:
    'practice_answers' | 'lessons_completed';
  @Type(() => Number) @IsInt() @Min(1) @Max(100000) target!: number;
  @IsISO8601() starts_at!: string;
  @IsISO8601() ends_at!: string;
}

@ApiTags('cohorts')
@ApiBearerAuth()
@Controller('cohorts')
export class CohortsController {
  constructor(private readonly cohorts: CohortsService) {}

  // ── Learners ────────────────────────────────────────────────────────────

  @Get('mine')
  mine(@CurrentUser() user: AuthUser) {
    return this.cohorts.mine(user.id);
  }

  @Get('course/:courseId')
  @ApiOperation({
    summary:
      "A course's cohorts (open ones for learners, all for its instructor)",
  })
  forCourse(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.forCourse(user, courseId);
  }

  @Post('join')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  join(@Body() dto: JoinDto, @CurrentUser() user: AuthUser) {
    return this.cohorts.join(user.id, dto);
  }

  @Post(':id/leave')
  leave(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.cohorts.leave(user.id, id);
  }

  @Get(':id')
  @ApiOperation({
    summary: "A cohort's week, classes, my group, assignments and challenges",
  })
  overview(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.overview(user, id);
  }

  @Post('classes/:id/join')
  @ApiOperation({
    summary:
      'Get the meeting link (from 15 minutes before) and be marked present',
  })
  joinClass(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.joinClass(user.id, id);
  }

  @Get('groups/:id')
  group(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.cohorts.group(user, id);
  }

  @Post('groups/:id/posts')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  post(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PostDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.post(user, id, dto.body);
  }

  @Delete('posts/:id')
  deletePost(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.deletePost(user, id);
  }

  @Post('posts/:id/report')
  reportPost(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.reportPost(user, id);
  }

  @Put('assignments/:id/submission')
  submit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SubmissionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.submit(user.id, id, dto.body);
  }

  @Get('assignments/:id/mine')
  myWork(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.myWork(user.id, id);
  }

  @Post('assignments/:id/review-next')
  @ApiOperation({
    summary: "Get a classmate's work to review (their name is not shown)",
  })
  reviewNext(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.reviewNext(user.id, id);
  }

  @Put('reviews/:id')
  saveReview(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.saveReview(user.id, id, dto);
  }

  // ── Instructors and mentors ─────────────────────────────────────────────

  @Post()
  @Roles('instructor', 'admin')
  @Audited('cohort.created')
  create(@Body() dto: CohortDto, @CurrentUser() user: AuthUser) {
    return this.cohorts.create(user, dto);
  }

  @Patch(':id')
  @Roles('instructor', 'admin')
  @Audited('cohort.updated', { targetType: 'cohort', targetParam: 'id' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CohortUpdateDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.update(user, id, dto);
  }

  @Get(':id/members')
  members(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.members(user, id);
  }

  @Post(':id/members')
  @Roles('instructor', 'admin')
  @Audited('cohort.member_added', { targetType: 'cohort', targetParam: 'id' })
  addMember(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MemberDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.addMember(user, id, dto);
  }

  @Delete(':id/members/:userId')
  @Roles('instructor', 'admin')
  @Audited('cohort.member_removed', { targetType: 'cohort', targetParam: 'id' })
  removeMember(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.removeMember(user, id, userId);
  }

  @Post(':id/classes')
  schedule(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ClassDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.scheduleClass(user, id, dto);
  }

  @Patch('classes/:id')
  updateClass(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ClassUpdateDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.updateClass(user, id, dto);
  }

  @Get('classes/:id/attendance')
  attendance(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.attendance(user, id);
  }

  @Post(':id/groups/auto')
  @Roles('instructor', 'admin')
  @ApiOperation({
    summary:
      'Replace the study groups with new ones (under-18s are grouped together)',
  })
  autoGroups(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: GroupsDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.autoGroups(user, id, dto.size ?? 5);
  }

  @Get(':id/reported-posts')
  reported(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.reportedPosts(user, id);
  }

  @Patch('posts/:id/hide')
  @Audited('cohort.post_hidden', {
    targetType: 'study_group_post',
    targetParam: 'id',
  })
  hidePost(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.hidePost(user, id);
  }

  @Post(':id/assignments')
  createAssignment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignmentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.createAssignment(user, id, dto);
  }

  @Get('assignments/:id/submissions')
  submissions(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.submissions(user, id);
  }

  @Post(':id/challenges')
  createChallenge(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChallengeDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.createChallenge(user, id, dto);
  }
}
