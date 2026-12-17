import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';

/**
 * The course an instructor review is recorded against. A review of an instructor is only
 * accepted from someone who bought one of that instructor's courses (and still has access),
 * so it can honestly be marked verified. A course id sent by the client must be one of the
 * instructor's courses that the reviewer bought.
 */
export async function reviewableCourseId(
  prisma: PrismaService,
  userId: string,
  instructorProfileId: string,
  requestedCourseId?: string,
): Promise<string> {
  const purchase = await prisma.coursePurchase.findFirst({
    where: {
      user_id: userId,
      access_revoked_at: null,
      course: { instructor_id: instructorProfileId },
      ...(requestedCourseId ? { course_id: requestedCourseId } : {}),
    },
    orderBy: { created_at: 'desc' },
    select: { course_id: true },
  });
  if (purchase) return purchase.course_id;
  if (requestedCourseId) {
    const course = await prisma.course.findUnique({
      where: { id: requestedCourseId },
      select: { instructor_id: true },
    });
    if (!course || course.instructor_id !== instructorProfileId) {
      throw new BadRequestException(
        'That course is not one of this instructor’s courses',
      );
    }
  }
  throw new ForbiddenException(
    'Only learners who took one of this instructor’s courses can review them',
  );
}
