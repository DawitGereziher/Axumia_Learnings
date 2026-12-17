import {
  learningDayNumber,
  liveStreak,
  nextStreak,
  startOfLearningDay,
} from './learning-day';
import { GamificationService, leaderboardName } from './gamification.service';

describe('learning days (Africa/Addis_Ababa, UTC+3)', () => {
  it('starts the day at 21:00 UTC the evening before', () => {
    expect(
      startOfLearningDay(new Date('2026-03-10T10:00:00Z')).toISOString(),
    ).toBe('2026-03-09T21:00:00.000Z');
    expect(
      startOfLearningDay(new Date('2026-03-10T22:30:00Z')).toISOString(),
    ).toBe('2026-03-10T21:00:00.000Z');
  });

  it('counts the same local day regardless of UTC date', () => {
    // 22:00 UTC on the 9th and 20:00 UTC on the 10th are the same day in Addis Ababa
    expect(learningDayNumber(new Date('2026-03-09T22:00:00Z'))).toBe(
      learningDayNumber(new Date('2026-03-10T20:00:00Z')),
    );
  });
});

describe('streaks', () => {
  const at = (iso: string) => new Date(iso);
  it('starts at 1, holds on the same day, grows the next day, resets after a gap', () => {
    expect(nextStreak(0, null, at('2026-03-10T08:00:00Z'))).toEqual({
      streak: 1,
      bonus: false,
    });
    expect(
      nextStreak(3, at('2026-03-10T05:00:00Z'), at('2026-03-10T18:00:00Z')),
    ).toEqual({ streak: 3, bonus: false });
    // 20:30 UTC (23:30 local) then 21:30 UTC (00:30 local next day): next day
    expect(
      nextStreak(3, at('2026-03-10T20:30:00Z'), at('2026-03-10T21:30:00Z')),
    ).toEqual({ streak: 4, bonus: false });
    expect(
      nextStreak(9, at('2026-03-10T08:00:00Z'), at('2026-03-12T08:00:00Z')),
    ).toEqual({ streak: 1, bonus: false });
  });

  it('gives the bonus on reaching 7 and 30 days', () => {
    expect(
      nextStreak(6, at('2026-03-10T08:00:00Z'), at('2026-03-11T08:00:00Z'))
        .bonus,
    ).toBe(true);
    expect(
      nextStreak(29, at('2026-03-10T08:00:00Z'), at('2026-03-11T08:00:00Z'))
        .bonus,
    ).toBe(true);
  });
});

describe('leaderboard', () => {
  it('shows first name and last initial only', () => {
    expect(leaderboardName('Abebe', 'Kebede')).toBe('Abebe K.');
    expect(leaderboardName('Abebe', null)).toBe('Abebe');
    expect(leaderboardName(null, null)).toBe('Learner');
  });

  it('returns no ids or emails and skips inactive accounts', async () => {
    const prisma = {
      userStats: {
        findMany: jest.fn().mockResolvedValue([
          { user_id: 'u1', total_xp: 500, level: 4 },
          { user_id: 'u2', total_xp: 300, level: 3 },
          { user_id: 'u3', total_xp: 100, level: 2 },
        ]),
      },
      user: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'u1', first_name: 'Abebe', last_name: 'Kebede', image: null },
          { id: 'u3', first_name: 'Sara', last_name: 'T', image: 'a.png' },
        ]),
      },
    };
    const svc = new GamificationService(prisma as never);
    const board = await svc.getLeaderboard();
    expect(board).toEqual([
      {
        rank: 1,
        name: 'Abebe K.',
        avatar: null,
        total_xp: 500,
        level: 4,
        current_streak: 0,
      },
      {
        rank: 2,
        name: 'Sara T.',
        avatar: 'a.png',
        total_xp: 100,
        level: 2,
        current_streak: 0,
      },
    ]);
    expect(prisma.user.findMany.mock.calls[0][0].where.status).toBe('active');
    expect(JSON.stringify(board)).not.toMatch(/u1|email/);
  });
});

describe('speed_learner badge', () => {
  function build(lessonsToday: number) {
    const createMany = jest.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      userBadge: { findMany: jest.fn().mockResolvedValue([]), createMany },
      xPLog: {
        count: jest.fn(({ where }) => {
          if (where.reason === 'lesson_complete' && where.created_at)
            return Promise.resolve(lessonsToday);
          if (where.reason === 'lesson_complete') return Promise.resolve(5);
          return Promise.resolve(0);
        }),
      },
    };
    const svc = new GamificationService(prisma as never);
    const check = (
      svc as unknown as {
        checkAndAwardBadges: (...a: unknown[]) => Promise<string[]>;
      }
    ).checkAndAwardBadges.bind(svc);
    return { check, prisma };
  }

  it('is awarded after 3 lessons in one learning day', async () => {
    const { check, prisma } = build(3);
    const awarded = await check('u1', { reason: 'lesson_complete' }, {}, 1);
    expect(awarded).toContain('speed_learner');
    const since = prisma.xPLog.count.mock.calls.find(
      (c) => c[0].where.created_at,
    )![0].where.created_at.gte as Date;
    expect(since.getTime()).toBe(startOfLearningDay(new Date()).getTime());
  });

  it('is not awarded with fewer', async () => {
    const { check } = build(2);
    const awarded = await check('u1', { reason: 'lesson_complete' }, {}, 1);
    expect(awarded).not.toContain('speed_learner');
  });
});

describe('live streak', () => {
  const now = new Date('2026-12-16T09:00:00Z');
  it('keeps the streak through yesterday and drops it after a missed day', () => {
    expect(liveStreak(5, new Date('2026-12-16T05:00:00Z'), now)).toBe(5);
    expect(liveStreak(5, new Date('2026-12-15T10:00:00Z'), now)).toBe(5);
    expect(liveStreak(5, new Date('2026-12-14T10:00:00Z'), now)).toBe(0);
    expect(liveStreak(5, null, now)).toBe(0);
  });
});

describe('server XP awards', () => {
  function build(duplicateInsideLock: boolean) {
    const create = jest.fn();
    const tx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      xPLog: {
        findFirst: jest
          .fn()
          .mockResolvedValue(duplicateInsideLock ? { id: 'x' } : null),
        create,
      },
      userStats: {
        upsert: jest.fn().mockResolvedValue({
          total_xp: 0,
          level: 1,
          current_streak: 0,
          longest_streak: 0,
          last_active: null,
        }),
        update: jest.fn(({ data }) => Promise.resolve({ ...data })),
      },
    };
    const prisma = {
      lessonProgress: { findFirst: jest.fn().mockResolvedValue({ id: 'p' }) },
      xPLog: {
        findFirst: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(0),
      },
      userBadge: {
        findMany: jest.fn().mockResolvedValue([]),
        createMany: jest.fn(),
      },
      $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
    };
    return { svc: new GamificationService(prisma as never), tx, create };
  }

  it('awards a finished lesson once, under a per-learner lock', async () => {
    const { svc, tx, create } = build(false);
    const res = await svc.awardXP('u1', {
      reason: 'lesson_complete',
      metadata: { lesson_id: 'l1' },
    });
    expect(tx.$executeRaw).toHaveBeenCalled();
    expect(create).toHaveBeenCalled();
    expect(res.awarded).toBeGreaterThan(0);
  });

  it('awards nothing when a parallel request got there first', async () => {
    const { svc, create } = build(true);
    const res = await svc.awardXP('u1', {
      reason: 'lesson_complete',
      metadata: { lesson_id: 'l1' },
    });
    expect(res.awarded).toBe(0);
    expect(create).not.toHaveBeenCalled();
  });

  it('never throws from the server-side award', async () => {
    const svc = new GamificationService({
      lessonProgress: {
        findFirst: jest.fn().mockRejectedValue(new Error('db')),
      },
    } as never);
    await expect(
      svc.awardFromServer('u1', {
        reason: 'lesson_complete',
        metadata: { lesson_id: 'l1' },
      }),
    ).resolves.toBeUndefined();
  });
});
