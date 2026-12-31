import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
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
import { Public } from '../identity/identity.decorators';
import { Audited } from '../identity/audited.decorator';
import { SkillsService } from './skills.service';
import { MasteryService } from './mastery.service';
import { PracticeService } from './practice.service';
import { QuestionBanksService } from './question-banks.service';

// ── DTOs ──────────────────────────────────────────────────────────────────────

class SkillQuery {
  @IsOptional() @IsIn(['curriculum', 'job']) framework?: string;
  @IsOptional() @IsString() @MaxLength(60) subject?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(12) grade?: number;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
}

class SkillDto {
  @IsString()
  @Length(2, 120)
  @Matches(/^[a-z0-9]+(?:[-.][a-z0-9]+)*$/)
  slug!: string;
  @IsString() @Length(1, 200) name!: string;
  @IsOptional() @IsString() @MaxLength(200) name_am?: string | null;
  @IsOptional() @IsString() @MaxLength(2000) description?: string | null;
  @IsOptional() @IsUUID() parent_id?: string | null;
  @IsOptional() @IsIn(['curriculum', 'job']) framework?: string;
  @IsOptional() @IsString() @MaxLength(60) subject?: string | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(12) grade?:
    number | null;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10000)
  position?: number;
}

class SkillUpdateDto {
  @IsOptional()
  @IsString()
  @Length(2, 120)
  @Matches(/^[a-z0-9]+(?:[-.][a-z0-9]+)*$/)
  slug?: string;
  @IsOptional() @IsString() @Length(1, 200) name?: string;
  @IsOptional() @IsString() @MaxLength(200) name_am?: string | null;
  @IsOptional() @IsString() @MaxLength(2000) description?: string | null;
  @IsOptional() @IsUUID() parent_id?: string | null;
  @IsOptional() @IsIn(['curriculum', 'job']) framework?: string;
  @IsOptional() @IsString() @MaxLength(60) subject?: string | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(12) grade?:
    number | null;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10000)
  position?: number;
  @IsOptional() @IsBoolean() is_active?: boolean;
}

class SkillImportItem {
  @IsString() @Length(2, 120) slug!: string;
  @IsString() @Length(1, 200) name!: string;
  @IsOptional() @IsString() @MaxLength(200) name_am?: string | null;
  @IsOptional() @IsString() @MaxLength(2000) description?: string | null;
  @IsOptional() @IsString() @MaxLength(120) parent_slug?: string | null;
  @IsOptional() @IsIn(['curriculum', 'job']) framework?: string;
  @IsOptional() @IsString() @MaxLength(60) subject?: string | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(12) grade?:
    number | null;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10000)
  position?: number;
}

class SkillImportDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2000)
  @ValidateNested({ each: true })
  @Type(() => SkillImportItem)
  skills!: SkillImportItem[];
}

class TagDto {
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID('all', { each: true })
  skill_ids!: string[];
}

class MasteryQuery {
  @IsOptional() @IsString() @MaxLength(60) subject?: string;
  @IsOptional() @IsIn(['curriculum', 'job']) framework?: string;
}

class StartDto {
  @IsIn(['review', 'adaptive', 'placement']) kind!:
    'review' | 'adaptive' | 'placement';
  @IsOptional() @IsUUID() course_id?: string;
  @IsOptional() @IsUUID() skill_id?: string;
  /** Download the session with its answers, to practise without a connection */
  @IsOptional() @IsBoolean() offline?: boolean;
}

class AnswerItem {
  @IsString() @Length(8, 64) @Matches(/^[A-Za-z0-9_-]+$/) client_id!: string;
  @IsString() @MaxLength(80) ref!: string;
  @IsString() @MaxLength(2000) answer!: string;
  @IsOptional() @IsISO8601() answered_at?: string;
}

class AnswersDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => AnswerItem)
  answers!: AnswerItem[];
}

class PlacementAnswerDto {
  @IsString() @MaxLength(80) ref!: string;
  @IsString() @MaxLength(2000) answer!: string;
}

class BankDto {
  @IsString() @Length(2, 200) title!: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string | null;
  @IsOptional() @IsString() @MaxLength(60) subject?: string | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(12) grade?:
    number | null;
  @IsOptional() @IsString() @Length(2, 10) language?: string;
  @IsOptional() @IsIn(['practice', 'exam']) purpose?: string;
  @IsOptional() @IsIn(['draft', 'published', 'archived']) status?: string;
  @IsOptional() @IsUUID() course_id?: string | null;
  @IsOptional() @IsString() @MaxLength(300) source?: string | null;
}

class BankUpdateDto {
  @IsOptional() @IsString() @Length(2, 200) title?: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string | null;
  @IsOptional() @IsString() @MaxLength(60) subject?: string | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(12) grade?:
    number | null;
  @IsOptional() @IsString() @Length(2, 10) language?: string;
  @IsOptional() @IsIn(['practice', 'exam']) purpose?: string;
  @IsOptional() @IsIn(['draft', 'published', 'archived']) status?: string;
  @IsOptional() @IsUUID() course_id?: string | null;
  @IsOptional() @IsString() @MaxLength(300) source?: string | null;
}

class BankQuestionDto {
  @IsOptional() @IsUUID() skill_id?: string | null;
  @IsIn(['multiple_choice', 'multiple_select', 'true_false', 'text'])
  type!: string;
  @IsString() @Length(1, 4000) stem!: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  options?: string[];
  @IsString() @MaxLength(500) correct!: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  accepted_answers?: string[];
  @IsOptional() @IsString() @MaxLength(4000) explanation?: string | null;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-4)
  @Max(4)
  difficulty?: number;
  @IsOptional() @IsIn(['draft', 'published', 'retired']) status?: string;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  position?: number;
}

class BankQuestionUpdateDto {
  @IsOptional() @IsUUID() skill_id?: string | null;
  @IsOptional()
  @IsIn(['multiple_choice', 'multiple_select', 'true_false', 'text'])
  type?: string;
  @IsOptional() @IsString() @Length(1, 4000) stem?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  options?: string[];
  @IsOptional() @IsString() @MaxLength(500) correct?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  accepted_answers?: string[];
  @IsOptional() @IsString() @MaxLength(4000) explanation?: string | null;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-4)
  @Max(4)
  difficulty?: number;
  @IsOptional() @IsIn(['draft', 'published', 'retired']) status?: string;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  position?: number;
}

class BankImportDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => BankQuestionDto)
  questions!: BankQuestionDto[];
}

const PRACTICE_THROTTLE = {
  short: { limit: 10, ttl: 1000 },
  long: { limit: 120, ttl: 60_000 },
};

// ── Skills map ────────────────────────────────────────────────────────────────

/** The skills map and tagging (phase A, docs/MASTERY.md). */
@ApiTags('Skills')
@ApiBearerAuth()
@Controller('skills')
export class SkillsController {
  constructor(private readonly skills: SkillsService) {}

  @Get()
  @Public()
  @ApiOperation({ summary: 'The skills map (active skills), with a filter' })
  list(@Query() q: SkillQuery) {
    return this.skills.list(q);
  }

  @Get('courses/:courseId/tags')
  @ApiOperation({
    summary:
      "[Instructor] A course's lessons and quiz questions with their skills",
  })
  courseTags(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.skills.courseTags(courseId, user);
  }

  @Put('lessons/:lessonId')
  @ApiOperation({ summary: '[Instructor] Set the skills a lesson teaches' })
  tagLesson(
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Body() dto: TagDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.skills.tagLesson(lessonId, dto.skill_ids, user);
  }

  @Put('questions/:questionId')
  @ApiOperation({
    summary: '[Instructor] Set the skills a quiz question tests',
  })
  tagQuestion(
    @Param('questionId', ParseUUIDPipe) questionId: string,
    @Body() dto: TagDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.skills.tagQuestion(questionId, dto.skill_ids, user);
  }

  @Post('admin')
  @Roles('admin')
  @Audited('admin.skill.created')
  @ApiOperation({ summary: '[Admin] Add a skill to the map' })
  create(@Body() dto: SkillDto) {
    return this.skills.create(dto);
  }

  @Post('admin/import')
  @Roles('admin')
  @HttpCode(HttpStatus.OK)
  @Audited('admin.skill.imported')
  @ApiOperation({ summary: '[Admin] Add or update many skills by slug' })
  import(@Body() dto: SkillImportDto) {
    return this.skills.import(dto.skills);
  }

  @Patch('admin/:id')
  @Roles('admin')
  @Audited('admin.skill.updated')
  @ApiOperation({ summary: '[Admin] Change a skill' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SkillUpdateDto) {
    return this.skills.update(id, dto);
  }

  @Delete('admin/:id')
  @Roles('admin')
  @Audited('admin.skill.removed')
  @ApiOperation({
    summary: '[Admin] Delete an unused skill, or switch off a used one',
  })
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.skills.remove(id);
  }

  @Get(':id')
  @Public()
  @ApiOperation({ summary: 'One skill with its place in the map' })
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.skills.get(id);
  }
}

// ── Mastery ───────────────────────────────────────────────────────────────────

@ApiTags('Mastery')
@ApiBearerAuth()
@Controller('mastery')
export class MasteryController {
  constructor(private readonly mastery: MasteryService) {}

  @Get('me')
  @ApiOperation({
    summary: 'My skills: what I have mastered, am learning and should review',
  })
  mine(@Query() q: MasteryQuery, @CurrentUser() user: AuthUser) {
    return this.mastery.mine(user.id, q);
  }

  @Get('me/courses/:courseId')
  @ApiOperation({
    summary: 'My skills per lesson of a course, and the lessons I could skip',
  })
  course(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.mastery.courseView(user.id, courseId);
  }
}

// ── Practice ──────────────────────────────────────────────────────────────────

@ApiTags('Practice')
@ApiBearerAuth()
@Controller('practice')
export class PracticeController {
  constructor(private readonly practice: PracticeService) {}

  @Get('today')
  @ApiOperation({
    summary:
      "Today's review: skills due, courses with practice, an open session",
  })
  today(@CurrentUser() user: AuthUser) {
    return this.practice.summary(user.id);
  }

  @Get('sessions')
  @ApiOperation({ summary: 'My recent practice sessions' })
  history(@CurrentUser() user: AuthUser) {
    return this.practice.history(user.id);
  }

  @Post('sessions')
  @Throttle(PRACTICE_THROTTLE)
  @ApiOperation({
    summary: 'Start a daily review, adaptive practice or placement test',
  })
  start(@Body() dto: StartDto, @CurrentUser() user: AuthUser) {
    return this.practice.start(user.id, dto);
  }

  @Get('sessions/:id')
  @ApiOperation({ summary: 'A practice session and its questions' })
  view(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.practice.view(id, user.id, true);
  }

  @Post('sessions/:id/answers')
  @HttpCode(HttpStatus.OK)
  @Throttle(PRACTICE_THROTTLE)
  @ApiOperation({
    summary: 'Send answers (one, or a queue saved offline); each counts once',
  })
  answers(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AnswersDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.practice.answer(id, user.id, dto.answers);
  }

  @Post('sessions/:id/finish')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'End a session early and see the summary' })
  finish(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.practice.finish(id, user.id);
  }

  @Post('sessions/:id/placement-answer')
  @HttpCode(HttpStatus.OK)
  @Throttle(PRACTICE_THROTTLE)
  @ApiOperation({
    summary: 'Answer the placement question showing and get the next one',
  })
  placementAnswer(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PlacementAnswerDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.practice.placementAnswer(id, user.id, dto);
  }
}

// ── Question banks ────────────────────────────────────────────────────────────

@ApiTags('Question banks')
@ApiBearerAuth()
@Controller('question-banks')
export class QuestionBanksController {
  constructor(private readonly banks: QuestionBanksService) {}

  @Get()
  @Roles('instructor', 'admin')
  @ApiOperation({ summary: '[Instructor] Banks I can edit (staff: all)' })
  list(@CurrentUser() user: AuthUser) {
    return this.banks.listMine(user);
  }

  @Post()
  @Roles('instructor', 'admin')
  @ApiOperation({
    summary:
      '[Instructor] Make a bank for one of my courses (staff: for everyone)',
  })
  create(@Body() dto: BankDto, @CurrentUser() user: AuthUser) {
    return this.banks.create(dto, user);
  }

  @Get(':id')
  @Roles('instructor', 'admin')
  @ApiOperation({
    summary: '[Instructor] A bank with its questions and answers',
  })
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.banks.get(id, user);
  }

  @Patch(':id')
  @Roles('instructor', 'admin')
  @ApiOperation({ summary: '[Instructor] Change or publish a bank' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: BankUpdateDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.banks.update(id, dto, user);
  }

  @Post(':id/questions')
  @Roles('instructor', 'admin')
  @ApiOperation({ summary: '[Instructor] Add a question' })
  addQuestion(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: BankQuestionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.banks.addQuestion(id, dto, user);
  }

  @Post(':id/import')
  @Roles('instructor', 'admin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '[Instructor] Add many questions at once' })
  import(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: BankImportDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.banks.importQuestions(id, dto.questions, user);
  }

  @Patch('questions/:questionId')
  @Roles('instructor', 'admin')
  @ApiOperation({ summary: '[Instructor] Change a question' })
  updateQuestion(
    @Param('questionId', ParseUUIDPipe) questionId: string,
    @Body() dto: BankQuestionUpdateDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.banks.updateQuestion(questionId, dto, user);
  }

  @Delete('questions/:questionId')
  @Roles('instructor', 'admin')
  @ApiOperation({
    summary: '[Instructor] Delete a question (answered ones are retired)',
  })
  removeQuestion(
    @Param('questionId', ParseUUIDPipe) questionId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.banks.removeQuestion(questionId, user);
  }
}
