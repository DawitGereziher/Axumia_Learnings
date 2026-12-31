import { reviewableCourseId } from '../reviews/reviewable-course';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Optional,
} from '@nestjs/common';
import { NotificationsInboxService } from '../notifications/inbox/notifications-inbox.service';
import { AdminAlertsService } from '../notifications/admin-alerts.service';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UpdatePreferencesDto } from './dto/update-preferences.dto';
import {
  SubmitInstructorProfileDto,
  UpdateRichInstructorProfileDto,
  SubmitKycApplicationDto,
  CreateInstructorReviewDto,
} from './dto/instructor-profile.dto';
import { PUBLIC_INSTRUCTOR_SELECT } from '../common/privacy/public-selects';
import {
  KycApplication,
  KycVaultService,
} from '../privacy/kyc/kyc-vault.service';

@Injectable()
export class UsersService {
  constructor(
    private prisma: PrismaService,
    private readonly kycVault: KycVaultService,
    @Optional() private readonly inbox?: NotificationsInboxService,
    @Optional() private readonly adminAlerts?: AdminAlertsService,
  ) {}

  // ── Profile ────────────────────────────────────────────────────────────────

  async findById(id: string) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async getProfile(id: string) {
    let user = await this.prisma.user.findUnique({
      where: { id },
      include: { instructorProfile: true },
    });
    if (
      user &&
      (user.role === 'instructor' || user.role === 'admin') &&
      !user.instructorProfile
    ) {
      await this.prisma.instructorProfile.create({
        data: {
          user_id: user.id,
          kyc_status: 'pending',
          is_active: true,
        },
      });
      user = await this.prisma.user.findUnique({
        where: { id },
        include: { instructorProfile: true },
      });
    }
    return user;
  }

  /** Safe explicit-field profile update — cannot mass-assign role or email */
  /**
   * Only columns of `users` change. Fields the form may also send that have no column there
   * (such as `phone`, which lives on the instructor profile) are accepted and ignored.
   */
  async updateProfile(id: string, dto: UpdateProfileDto) {
    return this.prisma.user.update({
      where: { id },
      data: pickUserProfileColumns(dto),
    });
  }

  /** Language, time zone and calendar (phase 6). Only the fields sent change. */
  async updatePreferences(id: string, dto: UpdatePreferencesDto) {
    const data: {
      locale?: string | null;
      time_zone?: string | null;
      calendar?: string;
    } = {};
    if (dto.locale !== undefined) data.locale = dto.locale;
    if (dto.time_zone !== undefined) data.time_zone = dto.time_zone;
    if (dto.calendar !== undefined) data.calendar = dto.calendar;
    return this.prisma.user.update({
      where: { id },
      data,
      select: { locale: true, time_zone: true, calendar: true },
    });
  }

  // ── Instructor KYC ────────────────────────────────────────────────────────

  /** Create or update instructor profile (older KYC submission with document keys only) */
  async submitInstructorProfile(
    userId: string,
    dto: SubmitInstructorProfileDto,
  ) {
    const { kyc_docs, kyc_status: _ignored, ...profile } = dto;
    void _ignored;
    const row = await this.prisma.instructorProfile.upsert({
      where: { user_id: userId },
      create: {
        user_id: userId,
        ...profile,
        kyc_status: 'submitted',
        kyc_submitted_at: new Date(),
      },
      update: {
        ...profile,
        kyc_status: 'submitted',
        kyc_submitted_at: new Date(),
      },
    });
    if (kyc_docs?.length) await this.kycVault.addDocuments(row.id, kyc_docs);
    return row;
  }

  /**
   * KYC submission with Fayda FAN, ID photos and a verification selfie. The application is
   * stored only encrypted (instructor_kyc); the profile keeps the review status.
   */
  async submitKycApplication(userId: string, dto: SubmitKycApplicationDto) {
    const application: KycApplication = {
      legal_name: dto.legal_name,
      phone: dto.phone,
      date_of_birth: dto.date_of_birth,
      gender: dto.gender,
      country: dto.country || 'Ethiopia',
      region: dto.region,
      residential_address: dto.residential_address,
      id_type: dto.id_type,
      id_number: dto.id_number,
      id_expiry: dto.id_expiry,
      fayda_fan_number: dto.fayda_fan_number,
      tin_number: dto.tin_number,
      id_front_doc: dto.id_front_doc,
      id_back_doc: dto.id_back_doc,
      selfie_doc: dto.selfie_doc,
      certificate_doc: dto.certificate_doc,
      other_docs: dto.kyc_docs,
      education_level: dto.education_level,
      institution: dto.institution,
      notes: dto.notes,
    };
    const submittedAt = new Date();
    const sealed = this.kycVault.sealed(application);
    const result = await this.prisma.$transaction(async (tx) => {
      const workflow = {
        kyc_status: 'submitted',
        kyc_submitted_at: submittedAt,
        kyc_rejection_reason: null,
      };
      const profile = await tx.instructorProfile.upsert({
        where: { user_id: userId },
        create: { user_id: userId, ...workflow },
        update: workflow,
      });
      await tx.instructorKyc.upsert({
        where: { profile_id: profile.id },
        create: {
          profile_id: profile.id,
          ...sealed,
          submitted_at: submittedAt,
        },
        update: { ...sealed, submitted_at: submittedAt, purge_after: null },
      });
      return {
        ...profile,
        kyc: {
          fayda_masked: sealed.fayda_masked,
          tin_masked: sealed.tin_masked,
          doc_count: sealed.doc_count,
        },
      };
    });
    // The applicant hears it arrived; identity-check admins get it in their queue (part 13)
    await this.inbox?.notifyEventAndEmail(
      userId,
      'kyc_submitted',
      {},
      '/settings/instructor?tab=kyc',
    );
    await this.adminAlerts
      ?.alert({
        type: 'admin_kyc_submitted',
        title: 'New identity check to review',
        body: 'An instructor sent an identity check. It is waiting in the KYC reviews.',
        link: '/admin/kyc',
        area: 'kyc',
      })
      .catch(() => undefined);
    return result;
  }

  /** The instructor's own application, decrypted, so the form can be filled in again. */
  async getOwnKycApplication(userId: string) {
    const profile = await this.prisma.instructorProfile.findUnique({
      where: { user_id: userId },
      select: {
        id: true,
        kyc_status: true,
        kyc_submitted_at: true,
        kyc_reviewed_at: true,
        kyc_rejection_reason: true,
      },
    });
    if (!profile) return { status: 'pending', application: null };
    const application = await this.kycVault.read(profile.id);
    return {
      status: profile.kyc_status,
      submitted_at: profile.kyc_submitted_at,
      reviewed_at: profile.kyc_reviewed_at,
      rejection_reason: profile.kyc_rejection_reason,
      application,
    };
  }

  /**
   * Update rich instructor profile (bio, skills, social links, etc.).
   * Safely upserts if profile does not exist yet.
   */
  async updateRichInstructorProfile(
    userId: string,
    dto: UpdateRichInstructorProfileDto,
  ) {
    const isSubmittingKyc =
      dto.kyc_status === 'submitted' ||
      (dto.kyc_docs && dto.kyc_docs.length > 0);

    const row = await this.prisma.instructorProfile.upsert({
      where: { user_id: userId },
      create: {
        user_id: userId,
        bio: dto.bio,
        headline: dto.headline,
        hourly_rate: dto.hourly_rate ?? 0,
        cover_image: dto.cover_image,
        profile_image: dto.profile_image,
        skills: dto.skills,
        languages: dto.languages,
        experience_years: dto.experience_years,
        location: dto.location,
        website_url: dto.website_url,
        linkedin_url: dto.linkedin_url,
        twitter_url: dto.twitter_url,
        youtube_url: dto.youtube_url,
        kyc_status: isSubmittingKyc ? 'submitted' : 'pending',
        kyc_submitted_at: isSubmittingKyc ? new Date() : undefined,
      },
      update: {
        bio: dto.bio,
        headline: dto.headline,
        hourly_rate: dto.hourly_rate,
        cover_image: dto.cover_image,
        profile_image: dto.profile_image,
        skills: dto.skills,
        languages: dto.languages,
        experience_years: dto.experience_years,
        location: dto.location,
        website_url: dto.website_url,
        linkedin_url: dto.linkedin_url,
        twitter_url: dto.twitter_url,
        youtube_url: dto.youtube_url,
        ...(isSubmittingKyc
          ? {
              kyc_status: 'submitted',
              kyc_submitted_at: new Date(),
              kyc_rejection_reason: null,
            }
          : {}),
      },
    });
    if (dto.kyc_docs?.length) {
      await this.kycVault.addDocuments(row.id, dto.kyc_docs);
    }
    return row;
  }

  // ── Instructor Public Profile ──────────────────────────────────────────────

  /** Get full public instructor profile (includes courses + reviews + stats) */
  async getPublicInstructorProfile(profileId: string) {
    const profile = await this.prisma.instructorProfile.findFirst({
      where: {
        OR: [{ id: profileId }, { user_id: profileId }],
      },
      select: {
        ...PUBLIC_INSTRUCTOR_SELECT,
        courses: {
          where: { status: 'published' },
          include: {
            _count: { select: { purchases: true, courseReviews: true } },
            courseReviews: {
              where: { is_hidden: false },
              select: { overall_rating: true },
            },
          },
          orderBy: { created_at: 'desc' },
        },
      },
    });
    if (!profile) throw new NotFoundException('Instructor not found');

    const [courseReviews, sessionReviews] = await Promise.all([
      this.prisma.courseReview.findMany({
        where: { course: { instructor_id: profile.id }, is_hidden: false },
        include: {
          user: {
            select: {
              id: true,
              first_name: true,
              last_name: true,
              image: true,
            },
          },
          course: { select: { id: true, title: true } },
        },
        orderBy: { created_at: 'desc' },
        take: 30,
      }),
      this.prisma.sessionReview.findMany({
        where: { instructor_id: profile.id },
        include: {
          student: {
            select: {
              id: true,
              first_name: true,
              last_name: true,
              image: true,
            },
          },
          booking: { select: { id: true, session_type: true } },
          helpSession: {
            include: {
              request: { select: { title: true, subject_area: true } },
            },
          },
        },
        orderBy: { created_at: 'desc' },
        take: 30,
      }),
    ]);

    const formattedCourseReviews = courseReviews.map((cr) => ({
      id: cr.id,
      rating: cr.overall_rating,
      comment: cr.comment || cr.title || '',
      created_at: cr.created_at,
      user: cr.user,
      course_title: cr.course?.title,
      course_id: cr.course?.id,
      type: 'course',
    }));

    const formattedSessionReviews = sessionReviews.map((sr) => ({
      id: sr.id,
      rating: sr.overall_rating,
      teaching_style_rating: sr.teaching_style_rating,
      communication_rating: sr.communication_rating,
      comment: sr.comment || '',
      created_at: sr.created_at,
      user: sr.student,
      type: sr.booking_id ? 'booking' : 'help',
      session_title: sr.booking_id
        ? '1-on-1 Mentorship Session'
        : sr.helpSession?.request?.title || 'Help Request Session',
    }));

    const allReviews = [
      ...formattedCourseReviews,
      ...formattedSessionReviews,
    ].sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    );

    const totalRatingSum = allReviews.reduce((sum, r) => sum + r.rating, 0);
    const avgRating =
      allReviews.length > 0
        ? (totalRatingSum / allReviews.length).toFixed(1)
        : profile.avg_rating && Number(profile.avg_rating) > 0
          ? Number(profile.avg_rating).toFixed(1)
          : '5.0';

    const formattedCourses = profile.courses.map((c: any) => {
      const ratings =
        c.courseReviews?.map((cr: any) => cr.overall_rating) || [];
      const totalScore = ratings.reduce((acc: number, r: number) => acc + r, 0);
      const cAvg = ratings.length > 0 ? totalScore / ratings.length : 0;
      const { courseReviews: _, ...rest } = c;
      return {
        ...rest,
        avgRating: Math.round(cAvg * 10) / 10,
        _count: { ...c._count, reviews: ratings.length },
      };
    });

    return {
      ...profile,
      courses: formattedCourses,
      reviews: allReviews,
      rating: avgRating,
      avg_rating: avgRating,
      total_reviews: allReviews.length,
    };
  }

  // ── Instructor Review ─────────────────────────────────────────────────────

  async createInstructorReview(
    userId: string,
    instructorId: string,
    dto: CreateInstructorReviewDto,
  ) {
    if (!dto.rating || dto.rating < 1 || dto.rating > 5) {
      throw new BadRequestException('Rating must be between 1 and 5 stars');
    }

    const profile = await this.prisma.instructorProfile.findFirst({
      where: { OR: [{ id: instructorId }, { user_id: instructorId }] },
    });
    if (!profile) throw new NotFoundException('Instructor profile not found');
    if (profile.user_id === userId) {
      throw new BadRequestException(
        'You cannot review your own instructor profile',
      );
    }

    const courseId = await reviewableCourseId(
      this.prisma,
      userId,
      profile.id,
      dto.course_id,
    );

    const ratingVal = Math.round(dto.rating);
    const review = await this.prisma.courseReview.upsert({
      where: { user_id_course_id: { user_id: userId, course_id: courseId } },
      update: {
        overall_rating: ratingVal,
        content_quality: ratingVal,
        instructor_quality: ratingVal,
        course_structure: ratingVal,
        value_for_money: ratingVal,
        comment: dto.comment?.trim() || null,
      },
      create: {
        user_id: userId,
        course_id: courseId,
        overall_rating: ratingVal,
        content_quality: ratingVal,
        instructor_quality: ratingVal,
        course_structure: ratingVal,
        value_for_money: ratingVal,
        comment: dto.comment?.trim() || null,
        is_verified: true,
      },
      include: {
        user: {
          select: { id: true, first_name: true, last_name: true, image: true },
        },
        course: { select: { id: true, title: true } },
      },
    });

    // Update denormalized avg_rating
    const allCourseReviews = await this.prisma.courseReview.findMany({
      where: { course: { instructor_id: profile.id }, is_hidden: false },
      select: { overall_rating: true },
    });
    if (allCourseReviews.length > 0) {
      const avg =
        allCourseReviews.reduce((s, r) => s + r.overall_rating, 0) /
        allCourseReviews.length;
      await this.prisma.instructorProfile.update({
        where: { id: profile.id },
        data: { avg_rating: avg },
      });
    }

    return {
      id: review.id,
      rating: review.overall_rating,
      comment: review.comment || '',
      created_at: review.created_at,
      user: review.user,
      course_title: review.course?.title,
    };
  }

  // ── Directory ────────────────────────────────────────────────────────────

  /** Browse public instructor directory — only approved, active instructors */
  async listInstructors(page = 1, limit = 20, search?: string) {
    const skip = (page - 1) * limit;
    const where = {
      kyc_status: 'approved',
      is_active: true,
      ...(search
        ? {
            OR: [
              {
                user: {
                  first_name: {
                    contains: search,
                    mode: 'insensitive' as const,
                  },
                },
              },
              {
                user: {
                  last_name: { contains: search, mode: 'insensitive' as const },
                },
              },
              { headline: { contains: search, mode: 'insensitive' as const } },
              { skills: { has: search } },
            ],
          }
        : {}),
    };

    const [data, total] = await this.prisma.$transaction([
      this.prisma.instructorProfile.findMany({
        where,
        select: PUBLIC_INSTRUCTOR_SELECT,
        skip,
        take: limit,
        orderBy: { avg_rating: 'desc' },
      }),
      this.prisma.instructorProfile.count({ where }),
    ]);
    return { data, total, page, limit };
  }

  // ── Student Purchases ────────────────────────────────────────────────────

  async getPurchases(userId: string) {
    return this.prisma.coursePurchase.findMany({
      where: {
        user_id: userId,
        access_revoked_at: null,
      },
      include: {
        course: {
          include: { instructor: { select: PUBLIC_INSTRUCTOR_SELECT } },
        },
      },
      orderBy: { created_at: 'desc' },
    });
  }

  // ── Student Dashboard ────────────────────────────────────────────────────

  /** Aggregate dashboard data for the student home screen */
  async getStudentDashboard(userId: string) {
    const [user, enrolledCourses, upcomingBookings, certificates] =
      await Promise.all([
        // Basic profile
        this.prisma.user.findUnique({
          where: { id: userId },
          select: {
            id: true,
            first_name: true,
            last_name: true,
            image: true,
            role: true,
          },
        }),

        // Enrolled courses with inline completion percentage
        this.prisma.coursePurchase.findMany({
          where: {
            user_id: userId,
            access_revoked_at: null,
          },
          select: {
            id: true,
            course_id: true,
            completion_pct: true,
            completed_at: true,
            created_at: true,
            course: {
              select: {
                id: true,
                slug: true,
                title: true,
                thumbnail_url: true,
                total_lessons: true,
                instructor: {
                  select: {
                    user: { select: { first_name: true, last_name: true } },
                  },
                },
              },
            },
          },
          orderBy: { created_at: 'desc' },
          take: 8,
        }),

        // Upcoming bookings (via slot.starts_at)
        this.prisma.booking.findMany({
          where: {
            student_id: userId,
            status: { in: ['confirmed', 'pending'] },
            slot: { starts_at: { gte: new Date() } },
          },
          include: {
            slot: { select: { starts_at: true, ends_at: true } },
            instructor: {
              include: {
                user: {
                  select: { first_name: true, last_name: true, image: true },
                },
              },
            },
          },
          orderBy: { slot: { starts_at: 'asc' } },
          take: 5,
        }),

        // Earned certificates (no course relation — use course_id directly)
        this.prisma.certificate.findMany({
          where: { user_id: userId, revoked_at: null },
          orderBy: { issued_at: 'desc' },
          take: 5,
        }),
      ]);

    // XP total via raw query (xp_logs may not always be present)
    let totalXp = 0;
    try {
      const xpResult = await this.prisma.$queryRaw<[{ total: bigint }]>`
        SELECT COALESCE(SUM(amount), 0)::bigint AS total
        FROM xp_logs WHERE user_id = ${userId}::uuid`;
      totalXp = Number(xpResult[0]?.total ?? 0);
    } catch {
      // table doesn't exist yet in this environment — skip gracefully
    }

    // Badges via raw query (user_badges table)
    let badges: { badge_id: string; earned_at: Date }[] = [];
    try {
      badges = await this.prisma.$queryRaw`
        SELECT badge_id, earned_at FROM user_badges
        WHERE user_id = ${userId}::uuid
        ORDER BY earned_at DESC`;
    } catch {
      // skip gracefully
    }

    const coursesWithProgress = enrolledCourses.map((p) => ({
      ...p.course,
      purchase_id: p.id,
      progress: p.completion_pct,
      completed: !!p.completed_at,
    }));

    return {
      user,
      enrolled_count: coursesWithProgress.length,
      courses: coursesWithProgress,
      upcoming_bookings: upcomingBookings,
      certificates,
      gamification: { xp: totalXp, badges },
    };
  }

  // ── Instructor Follow ────────────────────────────────────────────────────

  async toggleFollowInstructor(userId: string, profileId: string) {
    const existing = await this.prisma.instructorFollow.findUnique({
      where: {
        user_id_instructor_id: { user_id: userId, instructor_id: profileId },
      },
    });

    if (existing) {
      await this.prisma.instructorFollow.delete({ where: { id: existing.id } });
      const count = await this.prisma.instructorFollow.count({
        where: { instructor_id: profileId },
      });
      return { following: false, followerCount: count };
    } else {
      await this.prisma.instructorFollow.create({
        data: { user_id: userId, instructor_id: profileId },
      });
      const count = await this.prisma.instructorFollow.count({
        where: { instructor_id: profileId },
      });
      return { following: true, followerCount: count };
    }
  }

  async getFollowStatus(userId: string | null, profileId: string) {
    const count = await this.prisma.instructorFollow.count({
      where: { instructor_id: profileId },
    });
    if (!userId) return { following: false, followerCount: count };

    const existing = await this.prisma.instructorFollow.findUnique({
      where: {
        user_id_instructor_id: { user_id: userId, instructor_id: profileId },
      },
    });
    return { following: !!existing, followerCount: count };
  }
}

/** The self-editable fields of UpdateProfileDto that are columns of `users`. */
export const USER_PROFILE_COLUMNS = [
  'first_name',
  'last_name',
  'image',
] as const;

export function pickUserProfileColumns(
  dto: UpdateProfileDto,
): Partial<Pick<UpdateProfileDto, (typeof USER_PROFILE_COLUMNS)[number]>> {
  const data: Partial<
    Pick<UpdateProfileDto, (typeof USER_PROFILE_COLUMNS)[number]>
  > = {};
  for (const key of USER_PROFILE_COLUMNS) {
    if (dto[key] !== undefined) data[key] = dto[key];
  }
  return data;
}
