import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Roles } from '../common/decorators/roles.decorator';
import {
  AuthUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { Audited } from '../identity/audited.decorator';
import { TutorService } from './tutor.service';
import { CopilotService } from './copilot.service';

class AskDto {
  @IsUUID() course_id!: string;
  @IsOptional() @IsUUID() lesson_id?: string;
  @IsOptional() @IsUUID() conversation_id?: string;
  @IsString() @Length(2, 2000) message!: string;
}

class ConversationQuery {
  @IsOptional() @IsUUID() course_id?: string;
}

class FeedbackDto {
  @IsOptional() @IsBoolean() helpful?: boolean;
  @IsOptional() @IsString() @Length(3, 500) report?: string;
}

class QuestionsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10)
  count?: number;
}

class GradeDto {
  @IsUUID() question_id!: string;
  @IsString() @Length(1, 2000) answer!: string;
}

class UsageQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  days?: number;
}

class ReportsQuery {
  @IsOptional() @IsString() @MaxLength(10) status?: string;
}

@ApiTags('tutor')
@ApiBearerAuth()
@Controller('tutor')
export class TutorController {
  constructor(private readonly tutor: TutorService) {}

  @Get('status')
  @ApiOperation({
    summary:
      'Whether the tutor is open to me, and how many questions I have left today',
  })
  status(@CurrentUser() user: AuthUser) {
    return this.tutor.status(user.id);
  }

  @Post('ask')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Ask the tutor about a course I am enrolled in' })
  ask(@Body() dto: AskDto, @CurrentUser() user: AuthUser) {
    return this.tutor.ask(user.id, dto);
  }

  @Get('conversations')
  conversations(@Query() q: ConversationQuery, @CurrentUser() user: AuthUser) {
    return this.tutor.conversations(user.id, q.course_id);
  }

  @Get('conversations/:id')
  conversation(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.tutor.conversation(user.id, id);
  }

  @Delete('conversations/:id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.tutor.remove(user.id, id);
  }

  @Post('messages/:id/feedback')
  @ApiOperation({ summary: 'Rate a tutor answer, or report it for review' })
  feedback(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FeedbackDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.tutor.feedback(user.id, id, dto);
  }

  @Get('admin/usage')
  @Roles('admin')
  @ApiOperation({
    summary: 'AI use by day and purpose, limits and ratings (admin)',
  })
  usage(@Query() q: UsageQuery) {
    return this.tutor.usage(q.days ?? 30);
  }

  @Get('admin/reports')
  @Roles('admin')
  reports(@Query() q: ReportsQuery) {
    return this.tutor.reports(q.status !== 'all');
  }

  @Patch('admin/reports/:id/resolve')
  @Roles('admin')
  @Audited('tutor.report_resolved', {
    targetType: 'tutor_message',
    targetParam: 'id',
  })
  resolve(@Param('id', ParseUUIDPipe) id: string) {
    return this.tutor.resolveReport(id);
  }
}

@ApiTags('copilot')
@ApiBearerAuth()
@Controller('copilot')
@Roles('instructor', 'admin')
export class CopilotController {
  constructor(private readonly copilot: CopilotService) {}

  @Post('lessons/:lessonId/questions')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Draft practice questions from a lesson (instructor reviews before saving)',
  })
  questions(
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Body() dto: QuestionsDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.copilot.questions(lessonId, user.id, dto.count ?? 5);
  }

  @Post('lessons/:lessonId/summary')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  summary(
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.copilot.summary(lessonId, user.id);
  }

  @Post('lessons/:lessonId/captions/translate')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Draft Amharic captions from the English ones (instructor saves them as a track)',
  })
  translate(
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.copilot.translateCaptions(lessonId, user.id);
  }

  @Post('grade-suggestion')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Suggest whether a written answer is right (the instructor decides)',
  })
  grade(@Body() dto: GradeDto, @CurrentUser() user: AuthUser) {
    return this.copilot.gradeSuggestion(user.id, dto);
  }
}
