import { BadRequestException } from '@nestjs/common';
import { getQueueToken } from '@nestjs/bullmq';
import { AdminService, slugify } from './admin.service';
import { ALL_QUEUES, QUEUE_BOOKINGS } from '../queue/queue.constants';

function makeQueue(failed: Array<{ retry: jest.Mock }> = []) {
  return {
    getJobCounts: jest.fn().mockResolvedValue({ failed: failed.length }),
    getFailed: jest.fn().mockResolvedValue(failed),
  };
}

function build(
  opts: {
    prisma?: Record<string, unknown>;
    queues?: Record<string, unknown>;
    courses?: Record<string, unknown>;
  } = {},
) {
  const queues = opts.queues ?? {};
  const moduleRef = {
    get: jest.fn((token: string) => {
      const name = ALL_QUEUES.find((q) => getQueueToken(q) === token);
      if (!name || !queues[name]) throw new Error('not found');
      return queues[name];
    }),
  };
  const courses = {
    publishCourse: jest
      .fn()
      .mockResolvedValue({ id: 'c1', status: 'published' }),
    archiveCourse: jest
      .fn()
      .mockResolvedValue({ id: 'c1', status: 'archived' }),
    unpublishCourse: jest.fn().mockResolvedValue({ id: 'c1', status: 'draft' }),
    invalidateListCache: jest.fn().mockResolvedValue(undefined),
    ...opts.courses,
  };
  const svc = new AdminService(
    (opts.prisma ?? {}) as never,
    {} as never,
    {} as never,
    moduleRef as never,
    {} as never,
    {} as never,
    {} as never,
    courses as never,
  );
  return { svc, courses, moduleRef };
}

describe('AdminService queues', () => {
  it('reports every registered queue, the bookings queue included', async () => {
    const queues = Object.fromEntries(ALL_QUEUES.map((q) => [q, makeQueue()]));
    const { svc } = build({ queues });
    const status = await svc.getQueueStatus();
    expect(Object.keys(status.queues).sort()).toEqual([...ALL_QUEUES].sort());
    expect(ALL_QUEUES).toContain(QUEUE_BOOKINGS);
  });

  it('marks a queue it cannot read instead of failing', async () => {
    const { svc } = build({ queues: {} });
    const status = await svc.getQueueStatus();
    expect(status.queues[QUEUE_BOOKINGS]).toMatchObject({
      failed: 0,
      unavailable: true,
    });
  });

  it('retries failed jobs on any registered queue and rejects unknown names', async () => {
    const jobs = [{ retry: jest.fn() }, { retry: jest.fn() }];
    const { svc } = build({ queues: { [QUEUE_BOOKINGS]: makeQueue(jobs) } });
    await expect(svc.retryFailedJobs(QUEUE_BOOKINGS)).resolves.toMatchObject({
      retried: 2,
    });
    expect(jobs[0].retry).toHaveBeenCalled();
    await expect(svc.retryFailedJobs('nope')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

describe('AdminService courses', () => {
  it('publishes through the course service', async () => {
    const { svc, courses } = build();
    await svc.updateCourseStatus('c1', 'published', 'admin1');
    expect(courses.publishCourse).toHaveBeenCalledWith('c1', 'admin1');
  });

  it('archives instead of deleting a course with buyers or reviews', async () => {
    const prisma = {
      course: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'c1',
          _count: { purchases: 2, courseReviews: 0 },
        }),
        delete: jest.fn(),
      },
    };
    const { svc, courses } = build({ prisma });
    const res = await svc.deleteCourse('c1', 'admin1');
    expect(res).toMatchObject({ deleted: false, archived: true });
    expect(prisma.course.delete).not.toHaveBeenCalled();
    expect(courses.archiveCourse).toHaveBeenCalledWith('c1', 'admin1');
  });

  it('deletes a course nobody bought or reviewed', async () => {
    const prisma = {
      course: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'c1',
          _count: { purchases: 0, courseReviews: 0 },
        }),
        delete: jest.fn().mockResolvedValue({}),
      },
    };
    const { svc } = build({ prisma });
    await expect(svc.deleteCourse('c1', 'admin1')).resolves.toMatchObject({
      deleted: true,
    });
  });
});

describe('AdminService KYC', () => {
  function kycPrisma(role: string) {
    return {
      instructorProfile: {
        findUnique: jest.fn().mockResolvedValue({ id: 'p1', user_id: 'u1' }),
        update: jest.fn().mockResolvedValue({ id: 'p1' }),
      },
      instructorKyc: { updateMany: jest.fn().mockResolvedValue({}) },
      user: {
        updateMany: jest
          .fn()
          .mockImplementation(({ where }) =>
            Promise.resolve({ count: where.role === role ? 1 : 0 }),
          ),
      },
    };
  }

  it('promotes only students when approving, never demoting an admin', async () => {
    const prisma = kycPrisma('admin');
    const { svc } = build({ prisma });
    (svc as unknown as { privacySettings: unknown }).privacySettings = {
      number: () => 30,
    };
    await svc.updateKycStatusForUser('u1', 'approved', undefined, 'admin1');
    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'u1', role: 'student' },
      data: { role: 'instructor' },
    });
  });

  it('tells the applicant the decision, with the reason when rejected (part 13)', async () => {
    const prisma = kycPrisma('student');
    const { svc } = build({ prisma });
    const inbox = {
      notifyEventAndEmail: jest.fn().mockResolvedValue(undefined),
    };
    Object.assign(svc as unknown as Record<string, unknown>, {
      privacySettings: { number: () => 30 },
      inbox,
    });
    await svc.updateKycStatus('p1', 'approved');
    await svc.updateKycStatus('p1', 'rejected', 'The ID photo is blurred');
    expect(inbox.notifyEventAndEmail.mock.calls).toEqual([
      ['u1', 'kyc_approved', {}, '/instructor/courses'],
      [
        'u1',
        'kyc_rejected',
        { reason: 'The ID photo is blurred' },
        '/settings/instructor?tab=kyc',
      ],
    ]);
  });
});

describe('slugify', () => {
  it('makes a url-safe slug', () => {
    expect(slugify('  Data & AI 101 ')).toBe('data-ai-101');
  });
});
