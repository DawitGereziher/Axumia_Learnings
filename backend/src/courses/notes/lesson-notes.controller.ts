import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsString, MaxLength } from 'class-validator';
import { DAuthGuard } from '../../common/guards/d-auth.guard';
import {
  AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { LessonNotesService, NOTE_MAX_LENGTH } from './lesson-notes.service';

class SaveLessonNoteDto {
  @IsString()
  @MaxLength(NOTE_MAX_LENGTH)
  body!: string;
}

/** A learner's own notes on lessons, the same on the web and the phone (part 18). */
@ApiTags('Courses')
@ApiBearerAuth()
@UseGuards(DAuthGuard)
@Controller('courses')
export class LessonNotesController {
  constructor(private readonly notes: LessonNotesService) {}

  @Get('lessons/:lessonId/note')
  @ApiOperation({
    summary: "Your note on a lesson (empty when you haven't written one)",
  })
  get(
    @Param('lessonId', new ParseUUIDPipe()) lessonId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.notes.get(lessonId, user.id);
  }

  @Put('lessons/:lessonId/note')
  @Throttle({
    short: { limit: 5, ttl: 1000 },
    long: { limit: 120, ttl: 60_000 },
  })
  @ApiOperation({
    summary: 'Save your note on a lesson; an empty note deletes it',
  })
  save(
    @Param('lessonId', new ParseUUIDPipe()) lessonId: string,
    @Body() dto: SaveLessonNoteDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.notes.save(lessonId, user.id, dto.body);
  }

  @Get(':courseId/notes')
  @ApiOperation({ summary: 'All your notes in a course, in curriculum order' })
  list(
    @Param('courseId', new ParseUUIDPipe()) courseId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.notes.listForCourse(courseId, user.id);
  }
}
