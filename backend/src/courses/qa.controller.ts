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
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { DAuthGuard } from '../common/guards/d-auth.guard';
import {
  AuthUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { RequireVerifiedEmail } from '../identity/identity.decorators';
import { RequireParticipation } from '../privacy/age/participation.guard';
import { QaScope, QaService } from './qa.service';

class CourseQuestionDto {
  @IsString() @MaxLength(200) title!: string;
  @IsString() @MaxLength(5000) details!: string;
  @IsOptional() @IsUUID() lesson_id?: string;
}

class EditQuestionDto {
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  @IsOptional() @IsString() @MaxLength(5000) details?: string;
}

class EditAnswerDto {
  @IsString() @MaxLength(5000) answer!: string;
}

class HideDto {
  @IsBoolean() hidden!: boolean;
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}

class CourseQuestionsQuery {
  @IsOptional() @IsIn(['all', 'unanswered', 'mine']) scope?: QaScope;
  @IsOptional() @IsUUID() lesson_id?: string;
  @IsOptional() @Type(() => Number) page?: number;
}

/**
 * Course-wide questions, editing and moderation (platform checklist part 23). The lesson
 * routes (list, ask, answer, accept, upvote) stay on the courses controller.
 */
@ApiTags('Courses')
@ApiBearerAuth()
@UseGuards(DAuthGuard)
@Controller('courses')
export class QaController {
  constructor(private readonly qa: QaService) {}

  @Get(':courseId/questions')
  @ApiOperation({
    summary:
      'Questions in a course: all, unanswered or mine, newest first, 20 a page',
  })
  list(
    @Param('courseId', new ParseUUIDPipe()) courseId: string,
    @Query() q: CourseQuestionsQuery,
    @CurrentUser() user: AuthUser,
  ) {
    return this.qa.getCourseQuestions(courseId, user.id, {
      scope: q.scope,
      lessonId: q.lesson_id,
      page: Number.isFinite(q.page) ? Number(q.page) : 1,
    });
  }

  @Post(':courseId/questions')
  @RequireParticipation()
  @RequireVerifiedEmail()
  @Throttle({
    short: { limit: 2, ttl: 1000 },
    long: { limit: 20, ttl: 3_600_000 },
  })
  @ApiOperation({
    summary: 'Ask about the course as a whole, or one of its lessons',
  })
  ask(
    @Param('courseId', new ParseUUIDPipe()) courseId: string,
    @Body() body: CourseQuestionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.qa.addCourseQuestion(user.id, courseId, body);
  }

  @Patch('questions/:questionId')
  @ApiOperation({ summary: 'Edit your own question' })
  editQuestion(
    @Param('questionId', new ParseUUIDPipe()) id: string,
    @Body() body: EditQuestionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.qa.editQuestion(user.id, id, body);
  }

  @Delete('questions/:questionId')
  @ApiOperation({
    summary: "Delete your own question, or one in your course's Q&A",
  })
  deleteQuestion(
    @Param('questionId', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.qa.deleteQuestion(user.id, id);
  }

  @Patch('questions/:questionId/hidden')
  @ApiOperation({
    summary:
      "Hide or show a question in your course's Q&A (instructor or admin)",
  })
  hideQuestion(
    @Param('questionId', new ParseUUIDPipe()) id: string,
    @Body() body: HideDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.qa.setHidden(user.id, 'question', id, body.hidden, body.reason);
  }

  @Patch('answers/:answerId')
  @ApiOperation({ summary: 'Edit your own answer' })
  editAnswer(
    @Param('answerId', new ParseUUIDPipe()) id: string,
    @Body() body: EditAnswerDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.qa.editAnswer(user.id, id, body.answer);
  }

  @Delete('answers/:answerId')
  @ApiOperation({
    summary: "Delete your own answer, or one in your course's Q&A",
  })
  deleteAnswer(
    @Param('answerId', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.qa.deleteAnswer(user.id, id);
  }

  @Patch('answers/:answerId/hidden')
  @ApiOperation({
    summary:
      "Hide or show an answer in your course's Q&A (instructor or admin)",
  })
  hideAnswer(
    @Param('answerId', new ParseUUIDPipe()) id: string,
    @Body() body: HideDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.qa.setHidden(user.id, 'answer', id, body.hidden, body.reason);
  }
}
