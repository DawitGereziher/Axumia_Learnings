import {
  Controller,
  Get,
  Post,
  Patch,
  Put,
  Delete,
  Param,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
  Query,
  ParseUUIDPipe,
  StreamableFile,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { tmpdir } from 'os';
import { promises as fs } from 'fs';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiConsumes,
} from '@nestjs/swagger';
import { Audited } from '../identity/audited.decorator';
import { QtiService, MAX_QTI_BYTES } from './qti.service';
import { DAuthGuard } from '../common/guards/d-auth.guard';
import {
  CurrentUser,
  AuthUser,
} from '../common/decorators/current-user.decorator';
import { QuizService } from './quiz.service';
import { QuizAttemptsService } from './quiz-attempts.service';
import { CreateQuizDto } from './dto/create-quiz.dto';
import { UpdateQuizDto } from './dto/update-quiz.dto';
import { CreateQuestionDto } from './dto/create-question.dto';
import { UpdateQuestionDto } from './dto/update-question.dto';
import { SaveAnswersDto, SubmitAttemptDto } from './dto/submit-attempt.dto';
import { Throttle } from '@nestjs/throttler';

@ApiTags('Quizzes')
@Controller('quizzes')
export class QuizController {
  constructor(
    private quiz: QuizService,
    private attempts: QuizAttemptsService,
    private qti: QtiService,
  ) {}

  // ─── Student: Read quiz for a lesson ─────────────────────────────────────────
  // Returns the quiz with questions but WITHOUT correct answers (to prevent cheating)

  @Get('lesson/:lessonId')
  @UseGuards(DAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Get the quiz for a specific lesson (instructor receives full editing details; students receive sanitized questions)',
  })
  getQuizForLesson(
    @Param('lessonId') lessonId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.quiz.getQuizForLesson(lessonId, user.id);
  }

  // ─── Student: Start (or resume) an attempt ────────────────────────────────────

  @Post(':id/attempts')
  @UseGuards(DAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Start a quiz attempt, or resume the open one. The server records the start and deadline and returns the questions for this attempt.',
  })
  startAttempt(
    @Param('id', ParseUUIDPipe) quizId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.attempts.start(user.id, quizId);
  }

  // ─── Student: Submit an attempt ───────────────────────────────────────────────

  @Post(':id/attempt')
  @UseGuards(DAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Submit a quiz attempt (auto-graded). Pass attempt_id from the start call; untimed quizzes without a draw or shuffle also accept a direct submit.',
  })
  submitAttempt(
    @Param('id', ParseUUIDPipe) quizId: string,
    @Body() dto: SubmitAttemptDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.attempts.submit(user.id, quizId, dto);
  }

  // ─── Student: Save answers while the attempt is open (part 19) ─────────────────

  @Put(':id/attempts/:attemptId/answers')
  @UseGuards(DAuthGuard)
  @ApiBearerAuth()
  @Throttle({
    short: { limit: 5, ttl: 1000 },
    long: { limit: 240, ttl: 60_000 },
  })
  @ApiOperation({
    summary:
      'Save the answers given so far on an open attempt. If time runs out before you submit, these are graded.',
  })
  saveAnswers(
    @Param('id', ParseUUIDPipe) quizId: string,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
    @Body() dto: SaveAnswersDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.attempts.saveAnswers(user.id, quizId, attemptId, dto.answers);
  }

  // ─── Student: View my past attempts ──────────────────────────────────────────

  @Get(':id/attempts/mine')
  @UseGuards(DAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Get the current student's attempts for a quiz" })
  getMyAttempts(
    @Param('id', ParseUUIDPipe) quizId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.attempts.mine(user.id, quizId);
  }

  // ─── Instructor: Create a quiz for a lesson ───────────────────────────────────

  @Post()
  @UseGuards(DAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create a quiz for a lesson (instructor)' })
  createQuiz(@Body() dto: CreateQuizDto, @CurrentUser() user: AuthUser) {
    return this.quiz.createQuiz(user.id, dto);
  }

  // ─── Instructor: Update quiz settings ────────────────────────────────────────

  @Patch(':id')
  @UseGuards(DAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update quiz settings (instructor)' })
  updateQuiz(
    @Param('id') quizId: string,
    @Body() dto: UpdateQuizDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.quiz.updateQuiz(user.id, quizId, dto);
  }

  // ─── Instructor: Delete a quiz ────────────────────────────────────────────────

  @Delete(':id')
  @UseGuards(DAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Delete a quiz and all its questions (instructor)' })
  deleteQuiz(@Param('id') quizId: string, @CurrentUser() user: AuthUser) {
    return this.quiz.deleteQuiz(user.id, quizId);
  }

  // ─── Instructor: QTI 3.0 question exchange (phase 5, I-04) ──────────────────

  @Get(':id/qti')
  @UseGuards(DAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Download the quiz as a QTI 3.0 package (instructor)',
  })
  async exportQti(
    @Param('id', ParseUUIDPipe) quizId: string,
    @CurrentUser() user: AuthUser,
  ) {
    const { filename, zip } = await this.qti.exportQuiz(user.id, quizId);
    return new StreamableFile(zip, {
      type: 'application/zip',
      disposition: `attachment; filename="${filename}"`,
      length: zip.length,
    });
  }

  @Post(':id/qti')
  @UseGuards(DAuthGuard)
  @ApiBearerAuth()
  @Audited('quiz.qti_imported', { targetType: 'quiz', targetParam: 'id' })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({ destination: tmpdir() }),
      limits: { fileSize: MAX_QTI_BYTES, files: 1 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary:
      'Add questions from a QTI 3.0 or 2.1 package or item file to the quiz (instructor)',
  })
  async importQti(
    @Param('id', ParseUUIDPipe) quizId: string,
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    if (!file?.path) {
      throw new BadRequestException(
        'Attach the QTI zip or XML file as "file".',
      );
    }
    try {
      return await this.qti.importFile(user.id, quizId, file.path);
    } finally {
      await fs.rm(file.path, { force: true });
    }
  }

  // ─── Instructor: Add a question ───────────────────────────────────────────────

  @Post(':id/questions')
  @UseGuards(DAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Add a question to a quiz (instructor)' })
  addQuestion(
    @Param('id') quizId: string,
    @Body() dto: CreateQuestionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.quiz.addQuestion(user.id, quizId, dto);
  }

  // ─── Instructor: Edit a question ─────────────────────────────────────────────

  @Patch(':id/questions/:questionId')
  @UseGuards(DAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Edit a question (instructor)' })
  updateQuestion(
    @Param('id') quizId: string,
    @Param('questionId') questionId: string,
    @Body() dto: UpdateQuestionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.quiz.updateQuestion(user.id, quizId, questionId, dto);
  }

  // ─── Instructor: Delete a question ───────────────────────────────────────────

  @Delete(':id/questions/:questionId')
  @UseGuards(DAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Delete a question (instructor)' })
  deleteQuestion(
    @Param('id') quizId: string,
    @Param('questionId') questionId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.quiz.deleteQuestion(user.id, quizId, questionId);
  }

  // ─── Instructor: Reorder a question ──────────────────────────────────────────

  @Patch(':id/questions/:questionId/reorder')
  @UseGuards(DAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Move a question up or down (instructor)' })
  reorderQuestion(
    @Param('id') quizId: string,
    @Param('questionId') questionId: string,
    @Query('direction') direction: 'up' | 'down',
    @CurrentUser() user: AuthUser,
  ) {
    return this.quiz.reorderQuestion(user.id, quizId, questionId, direction);
  }

  // ─── Instructor: Results (part 19) ─────────────────────────────────────────────

  @Get(':id/results')
  @UseGuards(DAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'How a quiz is going: pass rate, average score and how often each question is answered right (instructor)',
  })
  getResults(
    @Param('id', ParseUUIDPipe) quizId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.quiz.getResults(user.id, quizId);
  }

  // ─── Instructor: View all student attempts ────────────────────────────────────

  @Get(':id/attempts')
  @UseGuards(DAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get all student attempts for a quiz (instructor)' })
  getAllAttempts(@Param('id') quizId: string, @CurrentUser() user: AuthUser) {
    return this.quiz.getAllAttempts(user.id, quizId);
  }
}
