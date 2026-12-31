import { ForbiddenException } from '@nestjs/common';
import {
  CourseAnalyticsService,
  biggestDrop,
} from './course-analytics.service';

describe('course analytics (part 29)', () => {
  it('finds the lesson where the largest share of learners stops', () => {
    expect(
      biggestDrop([
        { lesson_id: 'a', completed: 100 },
        { lesson_id: 'b', completed: 90 },
        { lesson_id: 'c', completed: 45 },
        { lesson_id: 'd', completed: 40 },
      ]),
    ).toEqual({ lesson_id: 'c', lost: 45, share: 50 });
    expect(biggestDrop([{ lesson_id: 'a', completed: 3 }])).toBeNull();
    expect(
      biggestDrop([
        { lesson_id: 'a', completed: 0 },
        { lesson_id: 'b', completed: 0 },
      ]),
    ).toBeNull();
  });

  it('shows a course only to its instructor or an admin', async () => {
    const prisma = {
      course: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'c',
          title: 'T',
          instructor: { user_id: 'owner' },
        }),
      },
    };
    const svc = new CourseAnalyticsService(prisma as never);
    await expect(
      svc.forCourse({ id: 'someone', role: 'instructor' }, 'c'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
