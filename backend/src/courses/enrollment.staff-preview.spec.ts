import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { EnrollmentService } from './enrollment.service';

const INSTRUCTOR = 'instructor-user';
const ADMIN = 'admin-user';
const LEARNER = 'learner-user';
const COURSE = 'course-1';
const LESSON = 'lesson-1';

type Purchase = {
  id: string;
  user_id: string;
  course_id: string;
  access_revoked_at: Date | null;
  completed_at: Date | null;
  completion_pct: number;
  course_version: number | null;
};

/** A small in-memory stand-in for the tables the enrollment service reads. */
function setup(purchases: Purchase[] = []) {
  const lesson = {
    id: LESSON,
    course_id: COURSE,
    requires_progress: false,
    duration_s: 60,
    is_free_preview: false,
  };
  const findPurchase = ({ where }: { where: Record<string, any> }) => {
    const row = where.id
      ? purchases.find((p) => p.id === where.id)
      : purchases.find(
          (p) =>
            p.user_id === where.user_id_course_id.user_id &&
            p.course_id === where.user_id_course_id.course_id,
        );
    if (!row) return Promise.resolve(null);
    if (where.access_revoked_at === null && row.access_revoked_at)
      return Promise.resolve(null);
    return Promise.resolve(row);
  };
  const prisma = {
    coursePurchase: {
      findUnique: jest.fn(findPurchase),
      create: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
    },
    course: {
      findUnique: jest.fn(({ where, select }) => {
        if (where.id !== COURSE) return Promise.resolve(null);
        if (select?.price) return Promise.resolve({ price: 0 });
        if (select?.instructor) {
          return Promise.resolve({ instructor: { user_id: INSTRUCTOR } });
        }
        return Promise.resolve({
          id: COURSE,
          status: 'published',
          price: 0,
          instructor: { user_id: INSTRUCTOR },
          sections: [{ id: 's1', position: 0 }],
          lessons: [{ id: LESSON, materials: [], quiz: null }],
        });
      }),
    },
    user: {
      findUnique: jest.fn(({ where }) =>
        Promise.resolve({ role: where.id === ADMIN ? 'admin' : 'student' }),
      ),
    },
    courseLesson: {
      findUnique: jest.fn(({ where }) =>
        Promise.resolve(where.id === LESSON ? lesson : null),
      ),
    },
    lessonProgress: {
      findUnique: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest
        .fn()
        .mockResolvedValue({ lesson_id: LESSON, completed: true }),
      count: jest.fn().mockResolvedValue(1),
    },
  };
  const versions = {
    requirementsFor: jest.fn().mockResolvedValue({
      required: [LESSON],
      newLessons: [],
      pinnedVersion: null,
      latestVersion: 1,
    }),
  };
  const gate = {
    assertUnlocked: jest.fn().mockResolvedValue(undefined),
    lockedLessonIds: jest.fn().mockResolvedValue(new Set<string>()),
  };
  const events = {
    lessonCompleted: jest.fn().mockResolvedValue(undefined),
    courseProgress: jest.fn().mockResolvedValue(undefined),
  };
  const service = new EnrollmentService(
    prisma as never,
    {} as never,
    versions as never,
    gate as never,
    events as never,
  );
  return { service, prisma, events, versions };
}

const realPurchase = (over: Partial<Purchase> = {}): Purchase => ({
  id: 'purchase-1',
  user_id: LEARNER,
  course_id: COURSE,
  access_revoked_at: null,
  completed_at: null,
  completion_pct: 0,
  course_version: 1,
  ...over,
});

const noWrites = (prisma: ReturnType<typeof setup>['prisma']) => {
  expect(prisma.coursePurchase.create).not.toHaveBeenCalled();
  expect(prisma.coursePurchase.upsert).not.toHaveBeenCalled();
  expect(prisma.coursePurchase.update).not.toHaveBeenCalled();
  expect(prisma.lessonProgress.upsert).not.toHaveBeenCalled();
};

describe('Staff previews create no purchase (C-12)', () => {
  describe('checkOwnership', () => {
    it.each([INSTRUCTOR, ADMIN])(
      'gives %s a staff preview without writing a purchase',
      async (userId) => {
        const { service, prisma } = setup();
        await expect(service.checkOwnership(userId, COURSE)).resolves.toEqual({
          owned: true,
          staffPreview: true,
          purchaseId: null,
          purchase: null,
        });
        noWrites(prisma);
      },
    );

    it('returns the learner purchase', async () => {
      const { service } = setup([realPurchase()]);
      const access = await service.checkOwnership(LEARNER, COURSE);
      expect(access).toMatchObject({
        owned: true,
        staffPreview: false,
        purchaseId: 'purchase-1',
      });
    });

    it('prefers a real purchase over a staff preview', async () => {
      const { service } = setup([
        realPurchase({ id: 'admin-purchase', user_id: ADMIN }),
      ]);
      await expect(
        service.checkOwnership(ADMIN, COURSE),
      ).resolves.toMatchObject({
        staffPreview: false,
        purchaseId: 'admin-purchase',
      });
    });

    it('refuses a learner without a purchase or with a refunded one', async () => {
      const { service } = setup([
        realPurchase({ access_revoked_at: new Date() }),
      ]);
      await expect(service.checkOwnership(LEARNER, COURSE)).resolves.toBeNull();
      await expect(
        service.checkOwnership('someone-else', COURSE),
      ).resolves.toBeNull();
    });

    it('never restores a refunded purchase for staff', async () => {
      const { service, prisma } = setup([
        realPurchase({
          id: 'old',
          user_id: INSTRUCTOR,
          access_revoked_at: new Date(),
        }),
      ]);
      await expect(
        service.checkOwnership(INSTRUCTOR, COURSE),
      ).resolves.toMatchObject({ staffPreview: true, purchaseId: null });
      noWrites(prisma);
    });
  });

  describe('getCourseProgress', () => {
    it('gives staff the usual shape with no purchase and no stored progress', async () => {
      const { service, prisma, versions } = setup();
      const progress = await service.getCourseProgress(INSTRUCTOR, COURSE);
      expect(progress).toMatchObject({
        purchaseId: null,
        owned: true,
        staffPreview: true,
        completionPct: 0,
        completedLessons: 0,
        totalLessons: 1,
        courseCompleted: false,
        progressMap: {},
      });
      expect(progress?.lessons).toHaveLength(1);
      expect(prisma.lessonProgress.findMany).not.toHaveBeenCalled();
      expect(versions.requirementsFor).toHaveBeenCalledWith({
        course_id: COURSE,
        course_version: null,
      });
      noWrites(prisma);
    });

    it('keeps the learner response', async () => {
      const { service } = setup([realPurchase()]);
      const progress = await service.getCourseProgress(LEARNER, COURSE);
      expect(progress).toMatchObject({
        purchaseId: 'purchase-1',
        owned: true,
        staffPreview: false,
      });
    });

    it('is null for someone who does not own the course', async () => {
      const { service } = setup();
      await expect(
        service.getCourseProgress(LEARNER, COURSE),
      ).resolves.toBeNull();
    });
  });

  describe('progress and completion during a staff preview', () => {
    it('answers progress with a no-op and awards nothing', async () => {
      const { service, prisma, events } = setup();
      const out = await service.updateProgress(
        ADMIN,
        '00000000-0000-4000-8000-000000000000',
        LESSON,
        30,
        60,
      );
      expect(out).toMatchObject({ completed: false, staffPreview: true });
      expect(events.lessonCompleted).not.toHaveBeenCalled();
      expect(events.courseProgress).not.toHaveBeenCalled();
      noWrites(prisma);
    });

    it('answers toggle-complete with a no-op and awards nothing', async () => {
      const { service, prisma, events } = setup();
      await expect(
        service.toggleLessonComplete(INSTRUCTOR, LESSON),
      ).resolves.toEqual({
        completed: false,
        lessonId: LESSON,
        staffPreview: true,
      });
      expect(events.lessonCompleted).not.toHaveBeenCalled();
      noWrites(prisma);
    });

    it('does not complete package content for staff', async () => {
      const { service, prisma, events } = setup();
      await expect(
        service.completeFromContent(INSTRUCTOR, LESSON),
      ).resolves.toBe(false);
      expect(events.lessonCompleted).not.toHaveBeenCalled();
      noWrites(prisma);
    });

    it('still refuses a learner who uses someone else’s purchase', async () => {
      const { service } = setup([realPurchase({ user_id: 'other' })]);
      await expect(
        service.updateProgress(LEARNER, 'purchase-1', LESSON, 10),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.updateProgress(LEARNER, 'missing', LESSON, 10),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('still records a learner completion and its events', async () => {
      const { service, prisma, events } = setup([realPurchase()]);
      await service.updateProgress(LEARNER, 'purchase-1', LESSON, 0);
      expect(prisma.lessonProgress.upsert).toHaveBeenCalled();
      expect(events.lessonCompleted).toHaveBeenCalledWith({
        userId: LEARNER,
        purchaseId: 'purchase-1',
        lessonId: LESSON,
      });
    });
  });

  describe('enrollFree', () => {
    it('writes no enrolment for staff', async () => {
      const { service, prisma } = setup();
      await expect(service.enrollFree(INSTRUCTOR, COURSE)).resolves.toEqual({
        purchase: null,
        alreadyEnrolled: true,
        staffPreview: true,
      });
      noWrites(prisma);
    });

    it('still enrols a learner', async () => {
      const { service, prisma } = setup();
      prisma.coursePurchase.create.mockResolvedValue({ id: 'new' });
      await expect(service.enrollFree(LEARNER, COURSE)).resolves.toEqual({
        purchase: { id: 'new' },
        alreadyEnrolled: false,
      });
    });
  });
});
