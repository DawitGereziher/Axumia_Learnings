import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Course access that comes from an institution's licence. A launch gives a free enrolment; the
 * enrolment is recorded in lti_enrollments only when the licence created or restored it, so taking
 * the licence away never removes a course the learner paid for themselves.
 */
@Injectable()
export class LtiLicenceService {
  constructor(private readonly prisma: PrismaService) {}

  async grantAccess(
    platformId: string,
    userId: string,
    courseId: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.coursePurchase.findUnique({
        where: { user_id_course_id: { user_id: userId, course_id: courseId } },
      });
      if (existing && !existing.access_revoked_at) return;
      const purchase = existing
        ? await tx.coursePurchase.update({
            where: { id: existing.id },
            data: { access_revoked_at: null },
          })
        : await tx.coursePurchase.create({
            data: { user_id: userId, course_id: courseId, amount_paid: 0 },
          });
      await tx.ltiEnrollment.upsert({
        where: {
          platform_id_user_id_course_id: {
            platform_id: platformId,
            user_id: userId,
            course_id: courseId,
          },
        },
        create: {
          platform_id: platformId,
          user_id: userId,
          course_id: courseId,
          purchase_id: purchase.id,
        },
        update: { purchase_id: purchase.id },
      });
    });
  }

  /** Ends the access this platform's licence gave for a course. Returns how many learners lost it. */
  async revokeLicence(platformId: string, courseId: string): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const enrollments = await tx.ltiEnrollment.findMany({
        where: { platform_id: platformId, course_id: courseId },
      });
      let revoked = 0;
      for (const e of enrollments) {
        // Another institution may still license the same course to the same learner.
        const other = await tx.ltiEnrollment.findFirst({
          where: {
            user_id: e.user_id,
            course_id: courseId,
            platform_id: { not: platformId },
            platform: {
              is_active: true,
              courses: { some: { course_id: courseId } },
            },
          },
        });
        if (!other) {
          await tx.coursePurchase.updateMany({
            where: { id: e.purchase_id, access_revoked_at: null },
            data: { access_revoked_at: new Date() },
          });
          revoked++;
        }
      }
      await tx.ltiEnrollment.deleteMany({
        where: { platform_id: platformId, course_id: courseId },
      });
      await tx.ltiPlatformCourse.deleteMany({
        where: { platform_id: platformId, course_id: courseId },
      });
      return revoked;
    });
  }
}
