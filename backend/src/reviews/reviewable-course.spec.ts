import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { reviewableCourseId } from './reviewable-course';

function prismaWith(purchase: unknown, course: unknown = null) {
  return {
    coursePurchase: { findFirst: jest.fn().mockResolvedValue(purchase) },
    course: { findUnique: jest.fn().mockResolvedValue(course) },
  } as any;
}

describe('reviewableCourseId', () => {
  it('returns the course of an unrevoked purchase', async () => {
    const prisma = prismaWith({ course_id: 'c1' });
    await expect(reviewableCourseId(prisma, 'u1', 'p1')).resolves.toBe('c1');
    expect(prisma.coursePurchase.findFirst.mock.calls[0][0].where).toEqual(
      expect.objectContaining({
        user_id: 'u1',
        access_revoked_at: null,
        course: { instructor_id: 'p1' },
      }),
    );
  });

  it('refuses a learner with no purchase', async () => {
    await expect(
      reviewableCourseId(prismaWith(null), 'u1', 'p1'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses a course that belongs to someone else', async () => {
    await expect(
      reviewableCourseId(
        prismaWith(null, { instructor_id: 'p2' }),
        'u1',
        'p1',
        'c9',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
