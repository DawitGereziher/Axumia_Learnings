import {
  ConflictException,
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CouponsService } from '../finance/coupons/coupons.service';
import { toMinor } from '../finance/money';
import { CourseVersionsService } from '../learning/course-versions.service';
import { LearningGateService } from '../learning/learning-gate.service';
import { LearningEventsService } from '../integrations/learning-events.service';
import {
  PROGRESS_RULES,
  acceptWatchTime,
  watchPercent,
} from '../learning/progress-rules';
import type { CoursePurchase } from '@prisma/client';

/**
 * What a user may do with a course. A learner's access comes from their purchase. The course's
 * own instructor and admins open any course as a staff preview: they get the content without a
 * purchase, and nothing is recorded for them (no purchase, progress, XP or certificate), so
 * previews never show up as enrolments, revenue or on the leaderboard (C-12).
 */
export type CourseAccess =
  | {
      owned: true;
      staffPreview: false;
      purchaseId: string;
      purchase: CoursePurchase;
    }
  | { owned: true; staffPreview: true; purchaseId: null; purchase: null };

/** The answer to a progress or completion call made during a staff preview: nothing is stored. */
function staffPreviewProgress(lessonId: string) {
  return {
    lesson_id: lessonId,
    completed: false,
    watched_s: 0,
    min_watch_pct: 0,
    staffPreview: true as const,
  };
}

@Injectable()
export class EnrollmentService {
  constructor(
    private prisma: PrismaService,
    private coupons: CouponsService,
    private versions: CourseVersionsService,
    private gate: LearningGateService,
    private events: LearningEventsService,
  ) {}

  /** Instructor of the course or an admin: never gated. */
  private async isStaff(userId: string, courseId: string): Promise<boolean> {
    const [course, user] = await Promise.all([
      this.prisma.course.findUnique({
        where: { id: courseId },
        select: { instructor: { select: { user_id: true } } },
      }),
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { role: true },
      }),
    ]);
    return course?.instructor?.user_id === userId || user?.role === 'admin';
  }

  private async isStaffForLesson(
    userId: string,
    lessonId: string,
  ): Promise<boolean> {
    const lesson = await this.prisma.courseLesson.findUnique({
      where: { id: lessonId },
      select: { course_id: true },
    });
    return !!lesson && (await this.isStaff(userId, lesson.course_id));
  }

  // ── Ownership check ──────────────────────────────────────────────────────────

  /**
   * The user's access to a course, or null. A purchase whose payment was fully refunded keeps
   * its row (for history) but has access_revoked_at set and grants nothing. Settlement creates
   * the purchase in the same database transaction that records the payment, so there is no
   * need to rebuild purchases from payment rows here. The course's own instructor and admins
   * get a staff preview, which writes nothing (C-12).
   */
  async checkOwnership(
    userId: string,
    courseId: string,
  ): Promise<CourseAccess | null> {
    const directPurchase = await this.prisma.coursePurchase.findUnique({
      where: { user_id_course_id: { user_id: userId, course_id: courseId } },
    });
    if (directPurchase && !directPurchase.access_revoked_at) {
      return {
        owned: true,
        staffPreview: false,
        purchaseId: directPurchase.id,
        purchase: directPurchase,
      };
    }
    if (await this.isStaff(userId, courseId)) {
      return {
        owned: true,
        staffPreview: true,
        purchaseId: null,
        purchase: null,
      };
    }
    return null;
  }

  // ── Free enroll ──────────────────────────────────────────────────────────────

  async enrollFree(userId: string, courseId: string) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
    });
    if (!course || course.status !== 'published') {
      throw new NotFoundException('Course not found');
    }
    if (Number(course.price) !== 0) {
      throw new ForbiddenException(
        'This course requires payment. Use the checkout flow.',
      );
    }
    const existing = await this.prisma.coursePurchase.findUnique({
      where: { user_id_course_id: { user_id: userId, course_id: courseId } },
    });
    if (existing && !existing.access_revoked_at) {
      return { purchase: existing, alreadyEnrolled: true };
    }
    // The instructor and admins already have the course as a staff preview; no enrolment row.
    if (await this.isStaff(userId, courseId)) {
      return { purchase: null, alreadyEnrolled: true, staffPreview: true };
    }
    if (existing?.access_revoked_at) {
      throw new ForbiddenException(
        'Your access to this course ended after a refund. Contact support to restore it.',
      );
    }

    const purchase = await this.prisma.coursePurchase.create({
      data: { user_id: userId, course_id: courseId, amount_paid: 0 },
    });
    return { purchase, alreadyEnrolled: false };
  }

  // ── Progress tracking ────────────────────────────────────────────────────────

  async updateProgress(
    userId: string,
    purchaseId: string,
    lessonId: string,
    watchedSeconds: number,
    totalSeconds?: number,
  ) {
    // ── Ownership gate: ensure this purchase belongs to the caller ────────────
    const purchase = await this.prisma.coursePurchase.findUnique({
      where: { id: purchaseId },
      select: { user_id: true, course_id: true, access_revoked_at: true },
    });
    if (
      !purchase ||
      purchase.user_id !== userId ||
      purchase.access_revoked_at
    ) {
      // A staff preview has no purchase of its own: answer without storing anything.
      if (await this.isStaffForLesson(userId, lessonId)) {
        return staffPreviewProgress(lessonId);
      }
    }
    if (!purchase) throw new NotFoundException('Purchase not found');
    if (purchase.user_id !== userId) {
      throw new ForbiddenException('This purchase does not belong to you');
    }
    if (purchase.access_revoked_at) {
      throw new ForbiddenException('Access to this course has ended');
    }

    const lesson = await this.prisma.courseLesson.findUnique({
      where: { id: lessonId },
    });
    if (!lesson || lesson.course_id !== purchase.course_id) {
      throw new NotFoundException('Lesson not found');
    }
    await this.gate.assertUnlocked(
      userId,
      lesson,
      await this.isStaff(userId, lesson.course_id),
    );

    // Text/reading lessons — complete immediately on first call
    if (!lesson.requires_progress) {
      const before = await this.prisma.lessonProgress.findUnique({
        where: {
          purchase_id_lesson_id: {
            purchase_id: purchaseId,
            lesson_id: lessonId,
          },
        },
        select: { completed: true },
      });
      const progress = await this.prisma.lessonProgress.upsert({
        where: {
          purchase_id_lesson_id: {
            purchase_id: purchaseId,
            lesson_id: lessonId,
          },
        },
        create: {
          purchase_id: purchaseId,
          lesson_id: lessonId,
          watched_s: 0,
          completed: true,
          min_watch_pct: 100,
          completed_at: new Date(),
        },
        update: {},
      });
      if (!before?.completed) {
        await this.events.lessonCompleted({ userId, purchaseId, lessonId });
      }
      await this.recalculateCourseCompletion(purchaseId);
      return progress;
    }

    const existing = await this.prisma.lessonProgress.findUnique({
      where: {
        purchase_id_lesson_id: { purchase_id: purchaseId, lesson_id: lessonId },
      },
    });
    const now = new Date();
    if (
      existing?.last_heartbeat_at &&
      now.getTime() - existing.last_heartbeat_at.getTime() <
        PROGRESS_RULES.MIN_INTERVAL_MS
    ) {
      return existing;
    }

    // Only count watch time that real time since the last heartbeat can explain (L-07)
    const decision = acceptWatchTime({
      previousWatched: existing?.watched_s ?? 0,
      reported: watchedSeconds,
      lastHeartbeatAt: existing?.last_heartbeat_at ?? null,
      now,
      durationS: lesson.duration_s ?? null,
    });
    const pct = watchPercent(
      decision.watched,
      lesson.duration_s ?? null,
      totalSeconds,
    );
    const isCompleted = pct >= PROGRESS_RULES.COMPLETE_AT_PCT;

    const progress = await this.prisma.lessonProgress.upsert({
      where: {
        purchase_id_lesson_id: { purchase_id: purchaseId, lesson_id: lessonId },
      },
      create: {
        purchase_id: purchaseId,
        lesson_id: lessonId,
        watched_s: decision.watched,
        completed: isCompleted,
        min_watch_pct: pct,
        rejected_seconds: decision.rejected,
        completed_at: isCompleted ? now : null,
        last_heartbeat_at: now,
      },
      update: {
        watched_s: decision.watched,
        min_watch_pct: Math.max(pct, existing?.min_watch_pct ?? 0),
        last_heartbeat_at: now,
        ...(decision.rejected > 0
          ? { rejected_seconds: { increment: decision.rejected } }
          : {}),
        ...(!existing?.completed && isCompleted
          ? { completed: true, completed_at: now }
          : {}),
      },
    });

    if (isCompleted && !existing?.completed) {
      await this.events.lessonCompleted({ userId, purchaseId, lessonId });
      await this.recalculateCourseCompletion(purchaseId);
    }

    return progress;
  }

  async toggleLessonComplete(
    userId: string,
    lessonId: string,
    purchaseId?: string,
  ) {
    const lesson = await this.prisma.courseLesson.findUnique({
      where: { id: lessonId },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');

    // Always resolve the caller's own purchase; a purchaseId from the client is only a hint
    // and must match it.
    const own = await this.prisma.coursePurchase.findUnique({
      where: {
        user_id_course_id: { user_id: userId, course_id: lesson.course_id },
        access_revoked_at: null,
      },
      select: { id: true },
    });
    if (!own && (await this.isStaff(userId, lesson.course_id))) {
      // Staff preview: nothing is stored, so the lesson stays not completed.
      return { completed: false, lessonId, staffPreview: true as const };
    }
    if (!own || (purchaseId && purchaseId !== own.id)) {
      throw new ForbiddenException('Not enrolled in course');
    }
    const pid = own.id;

    // Video and audio lessons complete by being watched; only reading lessons are ticked (L-07)
    if (lesson.requires_progress) {
      throw new ConflictException({
        statusCode: 409,
        code: 'LESSON_COMPLETES_BY_WATCHING',
        message: 'This lesson completes when you watch it',
      });
    }
    await this.gate.assertUnlocked(
      userId,
      lesson,
      await this.isStaff(userId, lesson.course_id),
    );

    const existing = await this.prisma.lessonProgress.findUnique({
      where: {
        purchase_id_lesson_id: { purchase_id: pid, lesson_id: lessonId },
      },
    });
    const newCompleted = !existing?.completed;

    await this.prisma.lessonProgress.upsert({
      where: {
        purchase_id_lesson_id: { purchase_id: pid, lesson_id: lessonId },
      },
      create: {
        purchase_id: pid,
        lesson_id: lessonId,
        completed: true,
        min_watch_pct: 100,
        completed_at: new Date(),
      },
      update: {
        completed: newCompleted,
        completed_at: newCompleted ? new Date() : null,
        ...(newCompleted ? { min_watch_pct: 100 } : {}),
      },
    });

    if (newCompleted) {
      await this.events.lessonCompleted({ userId, purchaseId: pid, lessonId });
    }
    await this.recalculateCourseCompletion(pid);
    return { completed: newCompleted, lessonId };
  }

  /**
   * Marks a lesson complete because its content reported completion (a SCORM or cmi5 package).
   * Never un-completes: a later failed attempt keeps the earlier completion.
   */
  async completeFromContent(
    userId: string,
    lessonId: string,
  ): Promise<boolean> {
    const lesson = await this.prisma.courseLesson.findUnique({
      where: { id: lessonId },
      select: { course_id: true },
    });
    if (!lesson) return false;
    const own = await this.prisma.coursePurchase.findUnique({
      where: {
        user_id_course_id: { user_id: userId, course_id: lesson.course_id },
      },
      select: { id: true, access_revoked_at: true },
    });
    if (!own || own.access_revoked_at) return false;
    const existing = await this.prisma.lessonProgress.findUnique({
      where: {
        purchase_id_lesson_id: { purchase_id: own.id, lesson_id: lessonId },
      },
      select: { completed: true },
    });
    if (existing?.completed) return false;
    await this.prisma.lessonProgress.upsert({
      where: {
        purchase_id_lesson_id: { purchase_id: own.id, lesson_id: lessonId },
      },
      create: {
        purchase_id: own.id,
        lesson_id: lessonId,
        completed: true,
        min_watch_pct: 100,
        completed_at: new Date(),
      },
      update: { completed: true, completed_at: new Date(), min_watch_pct: 100 },
    });
    await this.events.lessonCompleted({
      userId,
      purchaseId: own.id,
      lessonId,
    });
    await this.recalculateCourseCompletion(own.id);
    return true;
  }

  async getCourseProgress(userId: string, courseId: string) {
    const purchase = await this.prisma.coursePurchase.findUnique({
      where: {
        user_id_course_id: { user_id: userId, course_id: courseId },
        access_revoked_at: null,
      },
    });
    if (!purchase) {
      // Staff preview: the same shape with no purchase and no stored progress (C-12).
      if (await this.isStaff(userId, courseId)) {
        return this.buildProgress(userId, courseId, null);
      }
      return null;
    }
    return this.buildProgress(userId, courseId, purchase);
  }

  private async buildProgress(
    userId: string,
    courseId: string,
    purchase: CoursePurchase | null,
  ) {
    const [lessonProgressRows, course] = await Promise.all([
      purchase
        ? this.prisma.lessonProgress.findMany({
            where: { purchase_id: purchase.id },
          })
        : Promise.resolve([]),
      this.prisma.course.findUnique({
        where: { id: courseId },
        include: {
          sections: { orderBy: { position: 'asc' } },
          lessons: {
            orderBy: { position: 'asc' },
            where: { is_published: true },
            include: {
              materials: true,
              quiz: {
                select: {
                  id: true,
                  title: true,
                  pass_score: true,
                  is_gating: true,
                },
              },
            },
          },
        },
      }),
    ]);

    const progressMap = Object.fromEntries(
      lessonProgressRows.map((lp) => [
        lp.lesson_id,
        {
          completed: lp.completed,
          pct: lp.min_watch_pct ?? 0,
          watchedS: lp.watched_s,
        },
      ]),
    );

    const publishedLessons = course?.lessons ?? [];
    // A staff preview follows the latest published lessons.
    const requirements = await this.versions.requirementsFor(
      purchase ?? { course_id: courseId, course_version: null },
    );
    const required = new Set(requirements.required);
    const completedCount = requirements.required.filter(
      (id) => progressMap[id]?.completed,
    ).length;
    const completionPct =
      required.size === 0
        ? 0
        : Math.floor((completedCount / required.size) * 100);

    // Lessons still locked behind a gating quiz, so the player can show a lock (phase 4)
    const lockedLessonIds = (await this.isStaff(userId, courseId))
      ? new Set<string>()
      : await this.gate.lockedLessonIds(userId, courseId);

    return {
      purchaseId: purchase?.id ?? null,
      owned: true,
      staffPreview: !purchase,
      completionPct,
      completedLessons: completedCount,
      totalLessons: required.size,
      courseCompleted: !!purchase?.completed_at,
      sections: course?.sections ?? [],
      lessons: publishedLessons.map((l) => ({
        ...l,
        is_required: required.has(l.id),
        is_locked: lockedLessonIds.has(l.id),
      })),
      progressMap,
      pinnedVersion: requirements.pinnedVersion,
      latestVersion: requirements.latestVersion,
      newLessons: requirements.newLessons,
    };
  }

  // ── Wishlist ─────────────────────────────────────────────────────────────────

  async toggleWishlist(userId: string, courseId: string) {
    const existing = await this.prisma.wishlist.findUnique({
      where: { user_id_course_id: { user_id: userId, course_id: courseId } },
    });
    if (existing) {
      await this.prisma.wishlist.delete({ where: { id: existing.id } });
      return { wishlisted: false };
    }
    await this.prisma.wishlist.create({
      data: { user_id: userId, course_id: courseId },
    });
    return { wishlisted: true };
  }

  async removeFromWishlist(userId: string, courseId: string) {
    await this.prisma.wishlist.deleteMany({
      where: { user_id: userId, course_id: courseId },
    });
    return { wishlisted: false };
  }

  async getUserWishlist(userId: string) {
    const items = await this.prisma.wishlist.findMany({
      where: { user_id: userId },
      include: {
        course: {
          include: {
            instructor: {
              include: {
                user: { select: { first_name: true, last_name: true } },
              },
            },
            category: true,
          },
        },
      },
      orderBy: { created_at: 'desc' },
    });
    return items.map((i) => i.course);
  }

  // ── Coupons ──────────────────────────────────────────────────────────────────

  /**
   * Checks a coupon before checkout. With a course, also returns the discounted price.
   * The per-user limit and the final reservation are enforced at checkout.
   */
  async validateCoupon(code: string, courseId?: string) {
    let price = 0n;
    if (courseId) {
      const course = await this.prisma.course.findUnique({
        where: { id: courseId },
        select: { price: true },
      });
      if (!course) throw new NotFoundException('Course not found');
      price = toMinor(course.price.toString());
    }
    const quote = await this.coupons.quote(code, price, { courseId });
    const described = this.coupons.describe(quote);
    if (courseId) return described;
    return {
      code: described.code,
      discount_type: described.discount_type,
      discount_value: described.discount_value,
      valid: true,
    };
  }

  // ── Private helpers ──────────────────────────────────────────────────────────

  /** Recomputes completion against the lessons this learner is required to do (phase 4). */
  async recalculateCourseCompletion(purchaseId: string) {
    const purchase = await this.prisma.coursePurchase.findUnique({
      where: { id: purchaseId },
      select: {
        id: true,
        user_id: true,
        course_id: true,
        course_version: true,
        completion_pct: true,
        completed_at: true,
      },
    });
    if (!purchase) return;

    const { required } = await this.versions.requirementsFor(purchase);
    const completedCount =
      required.length === 0
        ? 0
        : await this.prisma.lessonProgress.count({
            where: {
              purchase_id: purchaseId,
              completed: true,
              lesson_id: { in: required },
            },
          });
    const pct =
      required.length === 0
        ? 0
        : Math.floor((completedCount / required.length) * 100);
    const isFullyComplete = pct >= 100;

    const completedNow = !purchase.completed_at && isFullyComplete;
    await this.prisma.coursePurchase.update({
      where: { id: purchaseId },
      data: {
        completion_pct: pct,
        ...(completedNow ? { completed_at: new Date() } : {}),
      },
    });
    await this.events.courseProgress({
      userId: purchase.user_id,
      purchaseId,
      courseId: purchase.course_id,
      percent: pct,
      previousPercent: purchase.completion_pct,
      completedNow,
    });
  }

  /** Moves the learner to the latest curriculum version and recomputes completion. */
  async upgradeCourseVersion(userId: string, courseId: string) {
    const result = await this.versions.upgrade(userId, courseId);
    if (result.changed) {
      const purchase = await this.prisma.coursePurchase.findUnique({
        where: { user_id_course_id: { user_id: userId, course_id: courseId } },
        select: { id: true },
      });
      if (purchase) await this.recalculateCourseCompletion(purchase.id);
    }
    return result;
  }
}
