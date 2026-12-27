import { reviewableCourseId } from './reviewable-course';
import {
  ConflictException,
  ForbiddenException,
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
  HttpCode,
  HttpStatus,
  BadRequestException,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AdminAlertsService } from '../notifications/admin-alerts.service';
import {
  ModerateReviewDto,
  ReportReviewDto,
  REPORTS_TO_FLAG,
  ReviewReportDecisionDto,
} from './dto/moderation.dto';
import { DAuthGuard } from '../common/guards/d-auth.guard';
import { ReviewValidationService } from './review-validation.service';
import { ReviewManagementService } from './review-management.service';
import { ReviewCommentService } from './review-comment.service';
import { InstructorResponseService } from './instructor-response.service';
import { ReviewsService } from './reviews.service';
import { PrismaService } from '../prisma/prisma.service';
import { Public, RequireVerifiedEmail } from '../identity/identity.decorators';
import { Roles } from '../common/decorators/roles.decorator';
import { Audited } from '../identity/audited.decorator';
import { RequireParticipation } from '../privacy/age/participation.guard';

@Controller('reviews')
export class ReviewsController {
  constructor(
    private reviewValidation: ReviewValidationService,
    private reviewManagement: ReviewManagementService,
    private reviewComment: ReviewCommentService,
    private instructorResponse: InstructorResponseService,
    private reviewsService: ReviewsService,
    private prisma: PrismaService,
    @Optional() private readonly adminAlerts?: AdminAlertsService,
  ) {}

  /** Responses belong to the instructor profile, not the user account. */
  private async assertReviewExists(reviewId: string): Promise<void> {
    const review = await this.prisma.courseReview.findUnique({
      where: { id: reviewId },
      select: { id: true },
    });
    if (!review) throw new NotFoundException('Review not found');
  }

  private async instructorProfileIdOf(userId: string): Promise<string> {
    const profile = await this.prisma.instructorProfile.findUnique({
      where: { user_id: userId },
      select: { id: true },
    });
    if (!profile) {
      throw new ForbiddenException('Only instructors can respond to reviews');
    }
    return profile.id;
  }

  // ─────────────────────────────────────────────────────────────────
  // 1-on-1 & Help Session Reviews (Teaching / Learning Style)
  // ─────────────────────────────────────────────────────────────────

  /**
   * Submit review for a completed 1-on-1 booking session
   */
  @Post('sessions/booking/:bookingId')
  @RequireParticipation()
  @RequireVerifiedEmail()
  @UseGuards(DAuthGuard)
  @HttpCode(HttpStatus.CREATED)
  async reviewBookingSession(
    @Request() req,
    @Param('bookingId') bookingId: string,
    @Body()
    body: {
      overall_rating: number;
      teaching_style_rating?: number;
      communication_rating?: number;
      comment?: string;
    },
  ) {
    const userId = req.user.id;
    return this.reviewsService.createBookingSessionReview(
      userId,
      bookingId,
      body,
    );
  }

  /**
   * Get review for a 1-on-1 booking session
   */
  @Public()
  @Get('sessions/booking/:bookingId')
  async getBookingSessionReview(@Param('bookingId') bookingId: string) {
    return this.reviewsService.getBookingSessionReview(bookingId);
  }

  /**
   * Submit review for a completed help request session
   */
  @Post('sessions/help/:helpSessionId')
  @RequireParticipation()
  @RequireVerifiedEmail()
  @UseGuards(DAuthGuard)
  @HttpCode(HttpStatus.CREATED)
  async reviewHelpSession(
    @Request() req,
    @Param('helpSessionId') helpSessionId: string,
    @Body()
    body: {
      overall_rating: number;
      teaching_style_rating?: number;
      communication_rating?: number;
      comment?: string;
    },
  ) {
    const userId = req.user.id;
    return this.reviewsService.createHelpSessionReview(
      userId,
      helpSessionId,
      body,
    );
  }

  /**
   * Get review for a help request session
   */
  @Public()
  @Get('sessions/help/:helpSessionId')
  async getHelpSessionReview(@Param('helpSessionId') helpSessionId: string) {
    return this.reviewsService.getHelpSessionReview(helpSessionId);
  }

  // ─────────────────────────────────────────────────────────────────
  // Course Reviews
  // ─────────────────────────────────────────────────────────────────

  /**
   * Get reviews for a course (Public)
   */
  @Public()
  @Get('course/:courseId')
  async getCourseReviews(
    @Param('courseId') courseId: string,
    @Query('is_verified') isVerified?: string,
    @Query('is_featured') isFeatured?: string,
    @Query('min_rating') minRating?: string,
    @Query('sort_by')
    sortBy?: 'recent' | 'helpful' | 'rating_high' | 'rating_low',
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    const filters = {
      is_verified:
        isVerified === 'true'
          ? true
          : isVerified === 'false'
            ? false
            : undefined,
      is_featured:
        isFeatured === 'true'
          ? true
          : isFeatured === 'false'
            ? false
            : undefined,
      min_rating:
        minRating && /^[1-5]$/.test(minRating) ? Number(minRating) : undefined,
      sort_by: (
        ['recent', 'helpful', 'rating_high', 'rating_low'] as const
      ).includes(sortBy as 'recent')
        ? sortBy
        : 'recent',
      // At most 50 a page, so one request can't pull every review
      limit: Math.min(50, Math.max(1, Number.parseInt(limit ?? '', 10) || 10)),
      offset: Math.max(0, Number.parseInt(offset ?? '', 10) || 0),
    };

    return this.reviewManagement.getCourseReviews(courseId, filters);
  }

  /**
   * Get course rating statistics (Public)
   */
  @Public()
  @Get('course/:courseId/stats')
  async getCourseRatingStats(@Param('courseId') courseId: string) {
    return this.reviewManagement.getCourseRatingStats(courseId);
  }

  /**
   * Create a direct instructor review
   */
  @Post('instructor/:instructorId')
  @RequireParticipation()
  @RequireVerifiedEmail()
  @UseGuards(DAuthGuard)
  @HttpCode(HttpStatus.CREATED)
  async createInstructorReview(
    @Request() req,
    @Param('instructorId') instructorId: string,
    @Body() body: { rating: number; comment?: string; course_id?: string },
  ) {
    const userId = req.user.id;
    const profile = await this.prisma.instructorProfile.findFirst({
      where: { OR: [{ id: instructorId }, { user_id: instructorId }] },
    });
    if (!profile) throw new NotFoundException('Instructor profile not found');
    if (profile.user_id === userId) {
      throw new BadRequestException(
        'You cannot review your own instructor profile',
      );
    }
    if (!body.rating || body.rating < 1 || body.rating > 5) {
      throw new BadRequestException('Rating must be between 1 and 5');
    }

    // Determine course
    const courseId = await reviewableCourseId(
      this.prisma,
      userId,
      profile.id,
      body.course_id,
    );

    const ratingVal = Math.round(body.rating);
    const review = await this.prisma.courseReview.upsert({
      where: {
        user_id_course_id: {
          user_id: userId,
          course_id: courseId,
        },
      },
      update: {
        overall_rating: ratingVal,
        content_quality: ratingVal,
        instructor_quality: ratingVal,
        course_structure: ratingVal,
        value_for_money: ratingVal,
        comment: body.comment?.trim() || null,
      },
      create: {
        user_id: userId,
        course_id: courseId,
        overall_rating: ratingVal,
        content_quality: ratingVal,
        instructor_quality: ratingVal,
        course_structure: ratingVal,
        value_for_money: ratingVal,
        comment: body.comment?.trim() || null,
        is_verified: true,
      },
      include: {
        user: {
          select: { id: true, first_name: true, last_name: true, image: true },
        },
        course: { select: { id: true, title: true } },
      },
    });

    const all = await this.prisma.courseReview.findMany({
      where: {
        course: { instructor_id: profile.id },
        is_hidden: false,
      },
      select: { overall_rating: true },
    });
    if (all.length > 0) {
      const avg = all.reduce((s, r) => s + r.overall_rating, 0) / all.length;
      await this.prisma.instructorProfile.update({
        where: { id: profile.id },
        data: { avg_rating: avg },
      });
    }

    return {
      success: true,
      review: {
        id: review.id,
        rating: review.overall_rating,
        comment: review.comment || '',
        created_at: review.created_at,
        user: review.user,
        course_title: review.course?.title,
      },
    };
  }

  /**
   * Create a course review
   */
  @Post('course/:courseId')
  // Limits count per network address, which many people can share on a mobile network, so they
  // only stop bursts; one review per course and one open report per person are kept by the data
  @Throttle({
    short: { limit: 5, ttl: 1000 },
    long: { limit: 30, ttl: 60_000 },
  })
  @RequireParticipation()
  @RequireVerifiedEmail()
  @UseGuards(DAuthGuard)
  @HttpCode(HttpStatus.CREATED)
  async createCourseReview(
    @Request() req,
    @Param('courseId') courseId: string,
    @Body()
    reviewData: {
      overall_rating: number;
      content_quality?: number;
      instructor_quality?: number;
      course_structure?: number;
      value_for_money?: number;
      title?: string;
      comment?: string;
      pros?: string[];
      cons?: string[];
    },
  ) {
    const userId = req.user.id;

    // Validate review submission
    const validation = await this.reviewValidation.validateReviewSubmission(
      userId,
      courseId,
      reviewData,
    );
    if (!validation.valid) {
      // 400, so clients that check the status see the reasons.
      throw new BadRequestException({
        success: false,
        message: validation.errors.join(' '),
        errors: validation.errors,
        warnings: validation.warnings,
      });
    }

    const review = await this.reviewManagement.createCourseReview(
      userId,
      courseId,
      reviewData,
    );
    return {
      success: true,
      review,
      warnings: validation.warnings,
    };
  }

  /**
   * Update a review
   */
  @Put(':reviewId')
  async updateReview(
    @Request() req,
    @Param('reviewId') reviewId: string,
    @Body() reviewData: any,
  ) {
    const userId = req.user.id;
    return this.reviewManagement.updateReview(reviewId, userId, reviewData);
  }

  /**
   * Delete a review
   */
  @Delete(':reviewId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteReview(@Request() req, @Param('reviewId') reviewId: string) {
    const userId = req.user.id;
    await this.reviewManagement.deleteReview(reviewId, userId);
  }

  /**
   * Vote on a review as helpful
   */
  @Post(':reviewId/helpful')
  @Throttle({
    short: { limit: 5, ttl: 1000 },
    long: { limit: 30, ttl: 60_000 },
  })
  async voteReviewHelpful(@Request() req, @Param('reviewId') reviewId: string) {
    const userId = req.user.id;
    await this.assertReviewExists(reviewId);

    // Check if user already voted
    const existingVote = await this.prisma.reviewHelpfulVote.findFirst({
      where: {
        review_id: reviewId,
        user_id: userId,
      },
    });

    if (existingVote) {
      // Remove vote (toggle)
      await this.prisma.reviewHelpfulVote.delete({
        where: { id: existingVote.id },
      });

      const review = await this.prisma.courseReview.update({
        where: { id: reviewId },
        data: {
          helpful_count: {
            decrement: 1,
          },
        },
      });

      return { voted: false, helpful_count: review.helpful_count };
    } else {
      // Add vote
      await this.prisma.reviewHelpfulVote.create({
        data: {
          review_id: reviewId,
          user_id: userId,
          is_helpful: true,
        },
      });

      const review = await this.prisma.courseReview.update({
        where: { id: reviewId },
        data: {
          helpful_count: {
            increment: 1,
          },
        },
      });

      return { voted: true, helpful_count: review.helpful_count };
    }
  }

  /**
   * Report a review
   */
  @Post(':reviewId/report')
  @HttpCode(HttpStatus.CREATED)
  @Throttle({
    short: { limit: 5, ttl: 1000 },
    long: { limit: 30, ttl: 60_000 },
  })
  async reportReview(
    @Request() req,
    @Param('reviewId') reviewId: string,
    @Body() reportData: ReportReviewDto,
  ) {
    const userId = req.user.id;
    await this.assertReviewExists(reviewId);
    const reason = reportData.reason;
    const own = await this.prisma.courseReview.findFirst({
      where: { id: reviewId, user_id: userId },
      select: { id: true },
    });
    if (own) {
      throw new BadRequestException("You can't report your own review");
    }
    const open = await this.prisma.reviewReport.findFirst({
      where: { review_id: reviewId, reporter_id: userId, status: 'pending' },
      select: { id: true },
    });
    if (open) {
      throw new ConflictException('You have already reported this review');
    }

    const report = await this.prisma.reviewReport.create({
      data: {
        review_id: reviewId,
        reporter_id: userId,
        reason,
        description: reportData.description?.trim() || null,
        status: 'pending',
      },
    });

    // Several people reporting it puts it at the top of the moderation queue (part 22)
    const reporters = await this.prisma.reviewReport.findMany({
      where: { review_id: reviewId, status: 'pending' },
      distinct: ['reporter_id'],
      select: { reporter_id: true },
    });
    if (reporters.length === REPORTS_TO_FLAG) {
      await this.prisma.courseReview.update({
        where: { id: reviewId },
        data: { is_flagged: true },
      });
      await this.adminAlerts
        ?.alert({
          type: 'admin_review_reported',
          title: 'A review was reported several times',
          body: `${REPORTS_TO_FLAG} people reported the same course review. It is waiting in Reports.`,
          link: '/admin/reports',
          area: 'support',
        })
        .catch(() => undefined);
    }

    return { success: true, report: { id: report.id, status: report.status } };
  }

  // ─────────────────────────────────────────────────────────────────
  // Review Comments
  // ─────────────────────────────────────────────────────────────────

  /**
   * Get comments for a review
   */
  @Public()
  @Get(':reviewId/comments')
  async getReviewComments(
    @Param('reviewId') reviewId: string,
    @Query('include_replies') includeReplies?: string,
  ) {
    return this.reviewComment.getReviewComments(
      reviewId,
      includeReplies === 'true',
    );
  }

  /**
   * Add comment to a review
   */
  @Post(':reviewId/comments')
  @Throttle({
    short: { limit: 5, ttl: 1000 },
    long: { limit: 30, ttl: 60_000 },
  })
  @RequireParticipation()
  @RequireVerifiedEmail()
  @HttpCode(HttpStatus.CREATED)
  async addComment(
    @Request() req,
    @Param('reviewId') reviewId: string,
    @Body()
    commentData: {
      comment: string;
      parent_id?: string;
    },
  ) {
    const userId = req.user.id;
    return this.reviewComment.addComment(
      userId,
      reviewId,
      commentData.comment,
      commentData.parent_id,
    );
  }

  /**
   * Update a comment
   */
  @Put('comments/:commentId')
  async updateComment(
    @Request() req,
    @Param('commentId') commentId: string,
    @Body()
    commentData: {
      comment: string;
    },
  ) {
    const userId = req.user.id;
    return this.reviewComment.updateComment(
      commentId,
      userId,
      commentData.comment,
    );
  }

  /**
   * Delete a comment
   */
  @Delete('comments/:commentId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteComment(@Request() req, @Param('commentId') commentId: string) {
    const userId = req.user.id;
    await this.reviewComment.deleteComment(commentId, userId);
  }

  /**
   * Vote comment as helpful
   */
  @Post('comments/:commentId/helpful')
  async voteCommentHelpful(
    @Request() req,
    @Param('commentId') commentId: string,
  ) {
    const userId = req.user.id;
    return this.reviewComment.voteCommentHelpful(commentId, userId);
  }

  // ─────────────────────────────────────────────────────────────────
  // Instructor Responses
  // ─────────────────────────────────────────────────────────────────

  /**
   * Create instructor response to a review
   */
  @Post(':reviewId/instructor-response')
  @RequireParticipation()
  @RequireVerifiedEmail()
  @HttpCode(HttpStatus.CREATED)
  async createInstructorResponse(
    @Request() req,
    @Param('reviewId') reviewId: string,
    @Body()
    responseData: {
      course_id: string;
      response: string;
    },
  ) {
    const instructorId = await this.instructorProfileIdOf(req.user.id);
    return this.instructorResponse.createInstructorResponse(
      instructorId,
      responseData.course_id,
      reviewId,
      responseData.response,
    );
  }

  /**
   * Update instructor response
   */
  @Put('instructor-responses/:responseId')
  async updateInstructorResponse(
    @Request() req,
    @Param('responseId') responseId: string,
    @Body()
    responseData: {
      response: string;
    },
  ) {
    const instructorId = await this.instructorProfileIdOf(req.user.id);
    return this.instructorResponse.updateInstructorResponse(
      responseId,
      instructorId,
      responseData.response,
    );
  }

  /**
   * Delete instructor response
   */
  @Delete('instructor-responses/:responseId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteInstructorResponse(
    @Request() req,
    @Param('responseId') responseId: string,
  ) {
    const instructorId = await this.instructorProfileIdOf(req.user.id);
    await this.instructorResponse.deleteInstructorResponse(
      responseId,
      instructorId,
    );
  }

  /**
   * Toggle instructor response visibility
   */
  @Post('instructor-responses/:responseId/toggle-visibility')
  async toggleResponseVisibility(
    @Request() req,
    @Param('responseId') responseId: string,
  ) {
    const instructorId = await this.instructorProfileIdOf(req.user.id);
    return this.instructorResponse.toggleResponseVisibility(
      responseId,
      instructorId,
    );
  }

  /**
   * Get instructor's responses
   */
  @Get('instructor/responses')
  async getInstructorResponses(
    @Request() req,
    @Query('course_id') courseId?: string,
  ) {
    const instructorId = await this.instructorProfileIdOf(req.user.id);
    return this.instructorResponse.getInstructorResponses(
      instructorId,
      courseId,
    );
  }

  // ─────────────────────────────────────────────────────────────────
  // Admin Endpoints
  // ─────────────────────────────────────────────────────────────────

  /**
   * Moderate a review (admin only)
   */
  @Post(':reviewId/moderate')
  @Audited('admin.review.moderated', {
    targetType: 'review',
    targetParam: 'reviewId',
    bodyFields: ['action', 'status'],
  })
  @Roles('admin')
  async moderateReview(
    @Request() req,
    @Param('reviewId') reviewId: string,
    @Body() moderationData: ModerateReviewDto,
  ) {
    const moderatorId = req.user.id;
    await this.reviewManagement.moderateReview(
      reviewId,
      moderationData.action,
      moderatorId,
      moderationData.reason,
    );
    return { success: true };
  }

  /**
   * Moderate a comment (admin only)
   */
  @Post('comments/:commentId/moderate')
  @Audited('admin.review_comment.moderated', {
    targetType: 'review_comment',
    targetParam: 'commentId',
    bodyFields: ['action', 'status'],
  })
  @Roles('admin')
  async moderateComment(
    @Request() req,
    @Param('commentId') commentId: string,
    @Body()
    moderationData: {
      action: 'hide' | 'show';
    },
  ) {
    const moderatorId = req.user.id;
    await this.reviewComment.moderateComment(
      commentId,
      moderationData.action,
      moderatorId,
    );
    return { success: true };
  }

  /**
   * Get pending review reports (admin only)
   */
  @Get('admin/reports/pending')
  @Roles('admin')
  async getPendingReports() {
    return this.prisma.reviewReport.findMany({
      where: {
        status: 'pending',
      },
      take: 200,
      include: {
        review: {
          include: {
            user: {
              select: {
                id: true,
                first_name: true,
                last_name: true,
                email: true,
              },
            },
            course: {
              select: {
                id: true,
                title: true,
              },
            },
          },
        },
        reporter: {
          select: {
            id: true,
            first_name: true,
            last_name: true,
            email: true,
          },
        },
      },
      orderBy: {
        created_at: 'desc',
      },
    });
  }

  /**
   * Review a report (admin only)
   */
  @Post('admin/reports/:reportId/review')
  @Audited('admin.review_report.reviewed', {
    targetType: 'review_report',
    targetParam: 'reportId',
    bodyFields: ['action', 'status'],
  })
  @Roles('admin')
  async reviewReport(
    @Request() req,
    @Param('reportId') reportId: string,
    @Body() reviewData: ReviewReportDecisionDto,
  ) {
    const reviewedBy = req.user.id;

    await this.prisma.reviewReport.update({
      where: { id: reportId },
      data: {
        status: reviewData.status,
        reviewed_by: reviewedBy,
        reviewed_at: new Date(),
        resolution: reviewData.resolution,
      },
    });

    return { success: true };
  }

  /**
   * Auto-verify reviews (admin only)
   */
  @Post('admin/auto-verify')
  @Audited('admin.reviews.auto_verified')
  @Roles('admin')
  async autoVerifyReviews() {
    const count = await this.reviewValidation.autoVerifyReviews();
    return { success: true, verified_count: count };
  }
}
