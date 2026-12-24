import {
  Controller,
  Get,
  Post,
  Patch,
  Put,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
  Req,
  ParseUUIDPipe,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiBody } from '@nestjs/swagger';
import { DAuthGuard } from '../common/guards/d-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import {
  CurrentUser,
  AuthUser,
} from '../common/decorators/current-user.decorator';

import { CoursesService } from './courses.service';
import { LessonsService } from './lessons.service';
import { EnrollmentService } from './enrollment.service';
import { QaService } from './qa.service';

import { CreateCourseDto } from './dto/create-course.dto';
import { UpdateCourseDto } from './dto/update-course.dto';
import { QueryCoursesDto } from './dto/query-courses.dto';
import { AddLessonDto } from './dto/add-lesson.dto';
import { UpdateLessonDto } from './dto/update-lesson.dto';
import { AddSectionDto } from './dto/add-section.dto';
import { AddMaterialDto } from './dto/add-material.dto';
import { CurriculumOrderDto, UpdateSectionDto } from './dto/curriculum.dto';
import {
  RecordProgressDto,
  AddQuestionDto,
  AddAnswerDto,
  ValidateCouponDto,
  ToggleCompleteDto,
} from './dto/record-progress.dto';
import { Public, RequireVerifiedEmail } from '../identity/identity.decorators';
import { RequireParticipation } from '../privacy/age/participation.guard';

@ApiTags('Courses')
@Controller('courses')
export class CoursesController {
  constructor(
    private courses: CoursesService,
    private lessons: LessonsService,
    private enrollment: EnrollmentService,
    private qa: QaService,
  ) {}

  // ── Public browsing ──────────────────────────────────────────────────────────

  @Public()
  @Get()
  @ApiOperation({
    summary: 'Browse published courses (paginated, filterable, cached 5min)',
  })
  findAll(@Query() query: QueryCoursesDto) {
    return this.courses.findAll(query);
  }

  @Public()
  @Get('categories')
  @ApiOperation({ summary: 'List course categories' })
  listCategories() {
    return this.courses.listCategories();
  }

  @Public()
  @Get(':slug')
  @ApiOperation({
    summary:
      'Get course details by slug or ID (sensitive media URLs redacted for non-purchasers)',
  })
  findOne(@Param('slug') slug: string, @CurrentUser() user?: AuthUser) {
    // Public route: the global guard sets the user when a valid session is present.
    return this.courses.findOne(slug, user?.id);
  }

  // ── Instructor management ─────────────────────────────────────────────────────

  @Get('instructor/mine')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @ApiOperation({ summary: '[Instructor] List my courses (all statuses)' })
  findMyCourses(@CurrentUser() user: AuthUser) {
    return this.courses.findInstructorCourses(user.id);
  }

  @Get('instructor/analytics')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @ApiOperation({
    summary: '[Instructor] Get revenue, enrollment, and completion analytics',
  })
  getAnalytics(@CurrentUser() user: AuthUser) {
    return this.courses.getInstructorAnalytics(user.id);
  }

  @Post()
  @RequireVerifiedEmail()
  @ApiBearerAuth()
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @ApiOperation({
    summary: '[Instructor] Create a new course (starts as draft)',
  })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateCourseDto) {
    return this.courses.create(user.id, dto);
  }

  @Patch(':id')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @ApiOperation({
    summary:
      '[Instructor] Update course content/metadata (cannot change status here)',
  })
  update(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateCourseDto,
  ) {
    return this.courses.update(id, user.id, dto);
  }

  @Post(':id/publish')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      '[Instructor] Publish course (must have title, description, and ≥1 lesson)',
  })
  publishCourse(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.courses.publishCourse(id, user.id);
  }

  @Get(':id/readiness')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @ApiOperation({
    summary:
      '[Instructor] Publish checklist: required items block publishing, the others are advice',
  })
  getReadiness(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.courses.getReadiness(id, user.id);
  }

  @Post(':id/unpublish')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      '[Instructor] Back to draft: leaves the catalogue, buyers keep their access',
  })
  unpublishCourse(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.courses.unpublishByOwner(id, user.id);
  }

  @Post(':id/restore')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '[Instructor] Restore an archived course to draft' })
  restoreCourse(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.courses.restoreCourse(id, user.id);
  }

  @Put(':id/curriculum/order')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @ApiOperation({
    summary:
      "[Instructor] Set the order of every section and lesson, and each lesson's section",
  })
  reorderCurriculum(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CurriculumOrderDto,
  ) {
    return this.lessons.reorderCurriculum(id, user.id, dto);
  }

  @Delete(':id')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      '[Instructor] Archive (soft-delete) a course — hides from browse, preserves data',
  })
  archiveCourse(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.courses.archiveCourse(id, user.id);
  }

  @Post(':id/thumbnail-upload-url')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      '[Instructor] Get pre-signed R2 PUT URL for course thumbnail upload',
  })
  @ApiBody({
    schema: {
      type: 'object',
      properties: { contentType: { type: 'string', example: 'image/jpeg' } },
    },
  })
  getThumbnailUploadUrl(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Body('contentType') contentType: string,
  ) {
    return this.courses.getThumbnailUploadUrl(id, user.id, contentType);
  }

  // ── Lessons ──────────────────────────────────────────────────────────────────

  @Post(':id/lessons')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @ApiOperation({ summary: '[Instructor] Add lesson to course' })
  addLesson(
    @Param('id') courseId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: AddLessonDto,
  ) {
    return this.lessons.addLesson(courseId, user.id, dto);
  }

  @Patch('lessons/:lessonId')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @ApiOperation({ summary: '[Instructor] Update lesson' })
  updateLesson(
    @Param('lessonId') lessonId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateLessonDto,
  ) {
    return this.lessons.updateLesson(lessonId, user.id, dto);
  }

  @Delete('lessons/:lessonId')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '[Instructor] Delete lesson' })
  deleteLesson(
    @Param('lessonId') lessonId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lessons.deleteLesson(lessonId, user.id);
  }

  @Get('lessons/:lessonId/video-url')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard)
  @ApiOperation({
    summary: 'Get signed video URL for a lesson (rate-limited, logged)',
  })
  async getLessonVideoUrl(
    @Param('lessonId') lessonId: string,
    @CurrentUser() user: AuthUser,
    @Req() request: any,
  ) {
    const requestIp = request.ip || request.connection?.remoteAddress;
    const userAgent = request.headers['user-agent'];
    const referrer = request.headers.referer || request.headers.referrer;
    return this.lessons.getLessonVideoUrl(
      lessonId,
      user.id,
      requestIp,
      userAgent,
      referrer,
    );
  }

  // ── Sections ─────────────────────────────────────────────────────────────────

  @Public()
  @Get(':id/sections')
  @ApiOperation({
    summary:
      'Course outline (public for published courses; drafts only for their instructor, admins and buyers)',
  })
  getSections(
    @Param('id', ParseUUIDPipe) courseId: string,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.lessons.getCourseSections(courseId, user?.id);
  }

  @Post(':id/sections')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @ApiOperation({ summary: '[Instructor] Add section to course' })
  addSection(
    @Param('id') courseId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: AddSectionDto,
  ) {
    return this.lessons.addSection(courseId, user.id, dto);
  }

  @Patch('sections/:sectionId')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @ApiOperation({
    summary: '[Instructor] Rename a section or change its description',
  })
  updateSection(
    @Param('sectionId', ParseUUIDPipe) sectionId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateSectionDto,
  ) {
    return this.lessons.updateSection(sectionId, user.id, dto);
  }

  @Delete('sections/:sectionId')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '[Instructor] Delete section (lessons moved to course root)',
  })
  deleteSection(
    @Param('sectionId') sectionId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lessons.deleteSection(sectionId, user.id);
  }

  // ── Materials ─────────────────────────────────────────────────────────────────

  @Post('lessons/:lessonId/materials')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @ApiOperation({ summary: '[Instructor] Add material to lesson' })
  addMaterial(
    @Param('lessonId') lessonId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: AddMaterialDto,
  ) {
    return this.lessons.addMaterial(lessonId, user.id, dto);
  }

  @Delete('materials/:materialId')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '[Instructor] Delete material' })
  deleteMaterial(
    @Param('materialId') materialId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lessons.deleteMaterial(materialId, user.id);
  }

  @Get('materials/:id/download-url')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard)
  @ApiOperation({
    summary:
      'Get signed download URL for lesson material (purchase required for paid)',
  })
  getMaterialDownloadUrl(
    @Param('id') materialId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lessons.getMaterialDownloadUrl(materialId, user.id);
  }

  // ── Enrollment & Ownership ────────────────────────────────────────────────────

  @Get(':id/check-purchase')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard)
  @ApiOperation({ summary: 'Check if current user has purchased this course' })
  async checkPurchase(
    @Param('id') courseId: string,
    @CurrentUser() user: AuthUser,
  ) {
    // A staff preview (the course's instructor or an admin) is owned without a purchase:
    // purchased and owned are true, purchaseId is null (C-12).
    const access = await this.enrollment.checkOwnership(user.id, courseId);
    return {
      purchased: !!access,
      owned: !!access,
      purchaseId: access?.purchaseId ?? null,
      staffPreview: access?.staffPreview ?? false,
    };
  }

  @Post(':id/enroll-free')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard)
  @ApiOperation({
    summary: 'Enroll in a free (price=0) course without payment',
  })
  enrollFree(@Param('id') courseId: string, @CurrentUser() user: AuthUser) {
    return this.enrollment.enrollFree(user.id, courseId);
  }

  // ── Progress Tracking ─────────────────────────────────────────────────────────

  @Post('lessons/:lessonId/progress')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard)
  @ApiOperation({
    summary:
      'Record lesson watch progress (anti-cheat, 80% threshold, user-ownership verified)',
  })
  recordProgress(
    @Param('lessonId') lessonId: string,
    @CurrentUser() user: AuthUser,
    @Body() body: RecordProgressDto,
  ) {
    // Pass user.id so EnrollmentService can verify the purchaseId belongs to this user
    return this.enrollment.updateProgress(
      user.id,
      body.purchaseId,
      lessonId,
      body.watchedSeconds,
      body.totalSeconds,
    );
  }

  @Post('lessons/:lessonId/toggle-complete')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard)
  @ApiOperation({
    summary:
      'Toggle completion for a reading or PDF lesson. Video and audio lessons complete by being watched.',
  })
  toggleLessonComplete(
    @Param('lessonId') lessonId: string,
    @CurrentUser() user: AuthUser,
    @Body() body: ToggleCompleteDto,
  ) {
    return this.enrollment.toggleLessonComplete(
      user.id,
      lessonId,
      body?.purchaseId,
    );
  }

  @Get(':id/progress')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard)
  @ApiOperation({
    summary: 'Get full course progress for authenticated student',
  })
  getCourseProgress(
    @Param('id') courseId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.enrollment.getCourseProgress(user.id, courseId);
  }

  @Post(':id/version/upgrade')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard)
  @ApiOperation({
    summary:
      "Move the learner's requirements to the course's latest version (new lessons become required)",
  })
  upgradeCourseVersion(
    @Param('id', ParseUUIDPipe) courseId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.enrollment.upgradeCourseVersion(user.id, courseId);
  }

  // ── Wishlist ──────────────────────────────────────────────────────────────────

  @Post(':id/wishlist')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Toggle wishlist status for a course' })
  toggleWishlist(
    @Param('id', ParseUUIDPipe) courseId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.enrollment.toggleWishlist(user.id, courseId);
  }

  @Delete(':id/wishlist')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Remove a course from the wishlist' })
  removeFromWishlist(
    @Param('id', ParseUUIDPipe) courseId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.enrollment.removeFromWishlist(user.id, courseId);
  }

  @Get('wishlist/mine')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard)
  @ApiOperation({ summary: 'Get current user wishlist' })
  getMyWishlist(@CurrentUser() user: AuthUser) {
    return this.enrollment.getUserWishlist(user.id);
  }

  // ── Coupons ───────────────────────────────────────────────────────────────────

  @Public()
  @Post('coupons/validate')
  @ApiOperation({ summary: 'Validate a promotional coupon code' })
  validateCoupon(@Body() body: ValidateCouponDto) {
    return this.enrollment.validateCoupon(body.code, body.courseId);
  }

  // ── Q&A ───────────────────────────────────────────────────────────────────────

  @Public()
  @Get('lessons/:lessonId/questions')
  @ApiOperation({ summary: 'List Q&A questions for a lesson' })
  getLessonQuestions(
    @Param('lessonId') lessonId: string,
    @Req() req: { user?: AuthUser },
  ) {
    return this.qa.getLessonQuestions(lessonId, req.user?.id ?? null);
  }

  @Post('lessons/:lessonId/questions')
  @RequireParticipation()
  @RequireVerifiedEmail()
  @ApiBearerAuth()
  @UseGuards(DAuthGuard)
  @ApiOperation({ summary: 'Post a question for a lesson' })
  postLessonQuestion(
    @Param('lessonId') lessonId: string,
    @CurrentUser() user: AuthUser,
    @Body() body: AddQuestionDto,
  ) {
    return this.qa.addLessonQuestion(
      user.id,
      lessonId,
      body.title,
      body.details,
    );
  }

  @Post('questions/:questionId/answers')
  @RequireParticipation()
  @RequireVerifiedEmail()
  @ApiBearerAuth()
  @UseGuards(DAuthGuard)
  @ApiOperation({ summary: 'Answer a lesson question' })
  postLessonAnswer(
    @Param('questionId') questionId: string,
    @CurrentUser() user: AuthUser,
    @Body() body: AddAnswerDto,
  ) {
    return this.qa.addLessonAnswer(user.id, questionId, body.answer);
  }

  @Patch('answers/:answerId/accept')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard)
  @ApiOperation({
    summary: 'Accept best answer for a question (question owner only)',
  })
  acceptAnswer(
    @Param('answerId') answerId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.qa.acceptLessonAnswer(user.id, answerId);
  }

  @Post('questions/:questionId/upvote')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Toggle your upvote on a question (one per user); returns { upvoted, upvotes }',
  })
  upvoteQuestion(
    @Param('questionId', ParseUUIDPipe) questionId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.qa.toggleLessonQuestionUpvote(user.id, questionId);
  }
}
