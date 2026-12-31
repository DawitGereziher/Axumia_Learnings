import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { MessagingService, orderedPair } from './messaging.service';

const T = 'teacher-user';
const S = 'student-user';
const COURSE = 'course-1';

function prismaMock(overrides: Record<string, unknown> = {}) {
  const base = {
    course: {
      findUnique: jest
        .fn()
        .mockResolvedValue({ title: 'Algebra', instructor: { user_id: T } }),
      findMany: jest.fn().mockResolvedValue([]),
    },
    coursePurchase: { findFirst: jest.fn().mockResolvedValue({ id: 'p' }) },
    booking: {
      findUnique: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
    },
    helpRequest: {
      findUnique: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
    },
    userBlock: {
      findFirst: jest.fn().mockResolvedValue(null),
      findUnique: jest.fn().mockResolvedValue(null),
      upsert: jest.fn(),
    },
    user: {
      findMany: jest.fn().mockResolvedValue([
        { id: S, age_status: 'adult', status: 'active', deleted_at: null },
        { id: T, age_status: 'adult', status: 'active', deleted_at: null },
      ]),
      findUnique: jest
        .fn()
        .mockResolvedValue({ first_name: 'Abebe', role: 'student' }),
    },
    conversation: {
      findUnique: jest.fn().mockResolvedValue(null),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockResolvedValue({ id: 'c1' }),
      update: jest.fn().mockResolvedValue({}),
    },
    directMessage: {
      count: jest.fn().mockResolvedValue(0),
      create: jest
        .fn()
        .mockImplementation(({ data }) =>
          Promise.resolve({ id: 'm1', ...data, created_at: new Date() }),
        ),
      findUnique: jest.fn(),
    },
    directMessageReport: { create: jest.fn() },
    $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  return Object.assign(base, overrides);
}

describe('private messages (part 26)', () => {
  it('keeps each pair in one order, so a pair has one conversation per context', () => {
    expect(orderedPair('b', 'a')).toEqual(['a', 'b']);
    expect(orderedPair('a', 'b')).toEqual(['a', 'b']);
  });

  it('lets an enrolled learner message the course instructor', async () => {
    const prisma = prismaMock();
    const svc = new MessagingService(prisma as never);
    await expect(
      svc.start({ id: S, role: 'student' }, 'course', COURSE),
    ).resolves.toEqual({ id: 'c1', created: true });
    const data = prisma.conversation.create.mock.calls[0][0].data;
    expect([data.user_a_id, data.user_b_id]).toEqual(orderedPair(S, T));
  });

  it('refuses a learner who is not enrolled', async () => {
    const prisma = prismaMock();
    prisma.coursePurchase.findFirst.mockResolvedValue(null);
    await expect(
      new MessagingService(prisma as never).start(
        { id: S, role: 'student' },
        'course',
        COURSE,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('makes the instructor name an enrolled learner', async () => {
    const svc = new MessagingService(prismaMock() as never);
    await expect(
      svc.start({ id: T, role: 'instructor' }, 'course', COURSE),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      svc.start({ id: T, role: 'instructor' }, 'course', COURSE, S),
    ).resolves.toMatchObject({ created: true });
  });

  it('keeps learners under the consent age to bookings and help requests', async () => {
    const prisma = prismaMock();
    prisma.user.findMany.mockResolvedValue([
      {
        id: S,
        age_status: 'minor_consented',
        status: 'active',
        deleted_at: null,
      },
      { id: T, age_status: 'adult', status: 'active', deleted_at: null },
    ]);
    await expect(
      new MessagingService(prisma as never).start(
        { id: S, role: 'student' },
        'course',
        COURSE,
      ),
    ).rejects.toThrow('consent age');
  });

  it('stops messages either way once someone blocks', async () => {
    const prisma = prismaMock();
    prisma.userBlock.findFirst.mockResolvedValue({ blocker_id: T });
    await expect(
      new MessagingService(prisma as never).start(
        { id: S, role: 'student' },
        'course',
        COURSE,
      ),
    ).rejects.toThrow("isn't taking messages");
  });

  it('notifies once until the other person reads, not for every message', async () => {
    const inbox = { notifyEvent: jest.fn().mockResolvedValue(undefined) };
    const read = new Date('2026-12-27T10:00:00Z');
    const prisma = prismaMock();
    const conv = {
      id: 'c1',
      context_type: 'course',
      user_a_id: orderedPair(S, T)[0],
      user_b_id: orderedPair(S, T)[1],
      a_last_read_at: read,
      b_last_read_at: read,
      last_message_at: read,
    };
    prisma.conversation.findUnique.mockResolvedValue(conv);
    const svc = new MessagingService(prisma as never, inbox as never);
    await svc.send(S, 'c1', 'Hello');
    expect(inbox.notifyEvent).toHaveBeenCalledTimes(1);
    prisma.conversation.findUnique.mockResolvedValue({
      ...conv,
      last_message_at: new Date('2026-12-27T11:00:00Z'),
    });
    await svc.send(S, 'c1', 'Are you there?');
    expect(inbox.notifyEvent).toHaveBeenCalledTimes(1);
  });

  it('hides conversations from anyone outside them, and refuses an empty message', async () => {
    const prisma = prismaMock();
    prisma.conversation.findUnique.mockResolvedValue({
      id: 'c1',
      user_a_id: 'x',
      user_b_id: 'y',
    });
    const svc = new MessagingService(prisma as never);
    await expect(svc.get(S, 'c1')).rejects.toBeInstanceOf(NotFoundException);
    await expect(svc.send(S, 'c1', '   ')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('refuses a report of your own message', async () => {
    const prisma = prismaMock();
    prisma.directMessage.findUnique.mockResolvedValue({
      id: 'm1',
      conversation_id: 'c1',
      sender_id: S,
    });
    prisma.conversation.findUnique.mockResolvedValue({
      id: 'c1',
      user_a_id: orderedPair(S, T)[0],
      user_b_id: orderedPair(S, T)[1],
    });
    await expect(
      new MessagingService(prisma as never).report(S, 'm1', 'spam'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
