import { periodBounds, parsePeriod } from './periods';
import {
  bayesianRating,
  competitionRanks,
  effectiveVisibility,
  instructorDisplayName,
  instructorScore,
  learnerDisplayName,
  percentileAtOrBelow,
  pointsToNextRank,
  qualityFactor,
  rankAmong,
} from './scoring';
import { LeaderboardService } from './leaderboard.service';
import { LeaderboardSettings } from './leaderboard.settings';
import { ConfigService } from '@nestjs/config';

describe('leaderboard periods (Africa/Addis_Ababa, UTC+3)', () => {
  // Wednesday 2026-12-23, 10:00 local
  const now = new Date('2026-12-23T07:00:00Z');

  it('starts weeks on Monday at local midnight', () => {
    const b = periodBounds('week', now);
    expect(b.from?.toISOString()).toBe('2026-12-20T21:00:00.000Z'); // Mon 21 Dec 00:00 local
    expect(b.resets_at?.toISOString()).toBe('2026-12-27T21:00:00.000Z');
    expect(b.to).toBe(now);
  });

  it('counts a Sunday late evening in the week it belongs to locally', () => {
    // 22:30 UTC on Sunday 27 Dec is 01:30 on Monday 28 Dec in Addis Ababa: a new week
    const b = periodBounds('week', new Date('2026-12-27T22:30:00Z'));
    expect(b.from?.toISOString()).toBe('2026-12-27T21:00:00.000Z');
  });

  it('uses calendar months and quarters', () => {
    expect(periodBounds('month', now).from?.toISOString()).toBe(
      '2026-11-30T21:00:00.000Z',
    );
    expect(periodBounds('month', now).resets_at?.toISOString()).toBe(
      '2026-12-31T21:00:00.000Z',
    );
    const q = periodBounds('quarter', new Date('2026-05-10T09:00:00Z'));
    expect(q.from?.toISOString()).toBe('2026-03-31T21:00:00.000Z'); // 1 April local
    expect(q.resets_at?.toISOString()).toBe('2026-06-30T21:00:00.000Z');
  });

  it('has no start or reset for all time', () => {
    expect(periodBounds('all', now)).toMatchObject({
      from: null,
      resets_at: null,
    });
  });

  it('falls back on unknown period names', () => {
    expect(parsePeriod('decade', 'week')).toBe('week');
    expect(parsePeriod('month', 'week')).toBe('month');
  });
});

describe('ranking helpers', () => {
  const rows = [{ score: 90 }, { score: 70 }, { score: 70 }, { score: 40 }];

  it('shares ranks on ties (1, 2, 2, 4)', () => {
    expect(competitionRanks(rows).map((r) => r.rank)).toEqual([1, 2, 2, 4]);
  });

  it('places an unranked score and says how far the next rank is', () => {
    expect(rankAmong(80, rows)).toBe(2);
    expect(rankAmong(95, rows)).toBe(1);
    expect(pointsToNextRank(70, rows)).toBe(21);
    expect(pointsToNextRank(90, rows)).toBeNull();
    expect(percentileAtOrBelow(70, rows)).toBe(75);
    expect(percentileAtOrBelow(5, [])).toBe(100);
  });
});

describe('instructor scoring', () => {
  it('pulls a lone review toward the platform mean', () => {
    // One 5-star review with a 4.0 platform mean and a prior of 5 reviews
    expect(bayesianRating(5, 1, 4)).toBeCloseTo(25 / 6, 5);
    // Many good reviews outweigh the prior
    expect(bayesianRating(4.8 * 200, 200, 4)).toBeGreaterThan(4.7);
    // No reviews and no platform data: the default mean
    expect(bayesianRating(0, 0, NaN)).toBe(4);
  });

  it('ranks a long good record above a single perfect review', () => {
    expect(bayesianRating(48 * 10, 100, 4)).toBeGreaterThan(
      bayesianRating(5, 1, 4),
    );
  });

  it('maps ratings to a 0.6 to 1.0 quality factor', () => {
    expect(qualityFactor(1)).toBeCloseTo(0.6);
    expect(qualityFactor(5)).toBeCloseTo(1);
    expect(qualityFactor(3)).toBeCloseTo(0.8);
    expect(qualityFactor(0)).toBeCloseTo(0.6);
    expect(qualityFactor(9)).toBeCloseTo(1);
  });

  it('adds answers, subtracts flagged sessions and never goes below zero', () => {
    const s = instructorScore(
      {
        learner_points: 100,
        questions_answered: 4,
        flagged_sessions: 1,
        rating_sum: 0,
        rating_count: 0,
      },
      5,
    );
    expect(s.answer_points).toBe(12);
    expect(s.penalty_points).toBe(-10);
    expect(s.score).toBe(102); // (100 + 12 - 10) × 1.0 at a 5.0 prior
    expect(
      instructorScore(
        {
          learner_points: 0,
          questions_answered: 0,
          flagged_sessions: 3,
          rating_sum: 0,
          rating_count: 0,
        },
        4,
      ).score,
    ).toBe(0);
  });
});

describe('leaderboard privacy rules', () => {
  it('never shows minors by name', () => {
    expect(effectiveVisibility('public', 'minor_consented')).toBe('anonymous');
    expect(effectiveVisibility('public', 'minor_pending')).toBe('anonymous');
    expect(effectiveVisibility('hidden', 'minor_consented')).toBe('hidden');
    expect(effectiveVisibility('public', 'adult')).toBe('public');
    expect(effectiveVisibility(null, 'unknown')).toBe('public');
    expect(effectiveVisibility('bogus', 'adult')).toBe('public');
  });

  it('shortens learner surnames and shows instructors in full', () => {
    expect(learnerDisplayName('Abebe', 'Kebede')).toBe('Abebe K.');
    expect(learnerDisplayName(null, 'Kebede')).toBe('K.');
    expect(instructorDisplayName('Hana', 'Girma')).toBe('Hana Girma');
    expect(instructorDisplayName(null, null)).toBe('Instructor');
  });
});

// ─── Service, with the database replaced by fixed rows ─────────────────────

const learnerRow = (over: Record<string, unknown>) => ({
  user_id: 'u',
  score: 100,
  last_at: new Date('2026-12-22T08:00:00Z'),
  first_name: 'Abebe',
  last_name: 'Kebede',
  image: 'a.png',
  age_status: 'adult',
  is_email_verified: true,
  role: 'student',
  visibility: 'public',
  excluded: false,
  level: 3,
  total_xp: 400,
  current_streak: 0,
  last_active: null,
  ...over,
});

function service(rows: unknown[], env: Record<string, string> = {}) {
  const prisma = {
    $queryRaw: jest.fn().mockResolvedValue(rows),
    course: { findUnique: jest.fn() },
    coursePurchase: { findFirst: jest.fn(), findMany: jest.fn() },
  };
  const settings = new LeaderboardSettings(
    new ConfigService({ LEADERBOARD_CACHE_SECONDS: '0', ...env }),
  );
  return { svc: new LeaderboardService(prisma as never, settings), prisma };
}

describe('LeaderboardService.learners', () => {
  const rows = [
    learnerRow({
      user_id: 'u1',
      score: 300,
      first_name: 'Sara',
      last_name: 'Tesfaye',
    }),
    learnerRow({ user_id: 'admin', score: 280, role: 'admin' }),
    learnerRow({ user_id: 'u2', score: 250, visibility: 'anonymous' }),
    learnerRow({ user_id: 'u3', score: 250, age_status: 'minor_consented' }),
    learnerRow({ user_id: 'u4', score: 200, visibility: 'hidden' }),
    learnerRow({ user_id: 'u5', score: 150, is_email_verified: false }),
    learnerRow({ user_id: 'u6', score: 120, excluded: true }),
    learnerRow({ user_id: 'u7', score: 90 }),
  ];

  it('ranks eligible learners only, shares tied ranks and hides ids', async () => {
    const { svc } = service(rows);
    const board = await svc.learners('week');
    expect(board.entries.map((e) => [e.rank, e.name, e.anonymous])).toEqual([
      [1, 'Sara T.', false],
      [2, null, true],
      [2, null, true],
      [4, 'Abebe K.', false],
    ]);
    expect(board.total_ranked).toBe(4);
    expect(board.entries[1].avatar).toBeNull();
    expect(JSON.stringify(board)).not.toMatch(/u1|u2|admin|email/);
  });

  it('marks the viewer’s own row', async () => {
    const { svc } = service(rows);
    const board = await svc.learners('week', { id: 'u7', role: 'student' });
    expect(board.entries.find((e) => e.is_me)?.rank).toBe(4);
  });

  it('ranks unverified accounts when the setting is off', async () => {
    const { svc } = service(rows, {
      LEADERBOARD_REQUIRE_VERIFIED_EMAIL: 'false',
    });
    const board = await svc.learners('week');
    expect(board.total_ranked).toBe(5);
  });

  it('keeps course boards to the course’s learners, instructor and admins', async () => {
    const { svc, prisma } = service(rows);
    prisma.course.findUnique.mockResolvedValue({
      id: 'c1',
      title: 'Algebra',
      instructor: { user_id: 'teacher' },
    });
    prisma.coursePurchase.findFirst.mockResolvedValue(null);
    await expect(svc.learners('week', null, 'c1')).rejects.toThrow(/Sign in/);
    await expect(
      svc.learners('week', { id: 'stranger', role: 'student' }, 'c1'),
    ).rejects.toThrow(/Only learners/);
    await expect(
      svc.learners('week', { id: 'teacher', role: 'instructor' }, 'c1'),
    ).resolves.toMatchObject({ course: { id: 'c1', title: 'Algebra' } });
    prisma.coursePurchase.findFirst.mockResolvedValue({ id: 'p' });
    await expect(
      svc.learners('week', { id: 'u1', role: 'student' }, 'c1'),
    ).resolves.toMatchObject({ total_ranked: 4 });
  });

  it('keeps the old all-time shape for older apps', async () => {
    const { svc } = service(rows);
    const legacy = await svc.legacyAllTime();
    expect(legacy[0]).toEqual({
      rank: 1,
      name: 'Sara T.',
      avatar: 'a.png',
      total_xp: 400,
      level: 3,
      current_streak: 0,
    });
    expect(legacy[1].name).toBe('Anonymous learner');
  });
});

describe('LeaderboardService standing', () => {
  const rows = [
    learnerRow({ user_id: 'u1', score: 300 }),
    learnerRow({ user_id: 'u4', score: 200, visibility: 'hidden' }),
    learnerRow({ user_id: 'u5', score: 150, is_email_verified: false }),
    learnerRow({ user_id: 'u7', score: 90 }),
  ];
  const standing = (svc: LeaderboardService, id: string) =>
    (
      svc as unknown as {
        learnerStanding: (u: string, p: string) => Promise<any>;
      }
    ).learnerStanding(id, 'week');

  it('gives hidden learners their private rank', async () => {
    const { svc } = service(rows);
    expect(await standing(svc, 'u4')).toMatchObject({
      status: 'hidden',
      rank: 2,
      xp: 200,
      xp_to_next_rank: 101,
    });
  });

  it('explains why someone is not ranked', async () => {
    const { svc } = service(rows);
    expect(await standing(svc, 'u5')).toMatchObject({
      status: 'verify_email',
      rank: null,
    });
    expect(await standing(svc, 'nobody')).toMatchObject({
      status: 'no_xp',
      rank: null,
      xp: 0,
    });
    expect(await standing(svc, 'u7')).toMatchObject({
      status: 'ranked',
      rank: 2,
      percentile: 50,
    });
  });
});

describe('LeaderboardService.instructors', () => {
  const inst = (over: Record<string, unknown>) => ({
    instructor_id: 'p',
    user_id: 'iu',
    first_name: 'Hana',
    last_name: 'Girma',
    image: null,
    profile_image: 'hana.png',
    headline: 'Maths teacher',
    kyc_status: 'approved',
    is_active: true,
    visible: true,
    excluded: false,
    learner_points: 0,
    raw_learner_points: 0,
    learners: 0,
    capped_learners: 0,
    lessons: 0,
    quizzes: 0,
    courses: 0,
    sessions: 0,
    questions_answered: 0,
    flagged_sessions: 0,
    rating_sum: 0,
    rating_count: 0,
    published_courses: 1,
    ...over,
  });

  it('ranks approved, visible instructors by quality-weighted points', async () => {
    const rows = [
      // Lots of activity but poorly rated
      inst({
        instructor_id: 'p1',
        user_id: 'i1',
        learner_points: 200,
        learners: 10,
        rating_sum: 30,
        rating_count: 20,
      }),
      // Less activity, well rated
      inst({
        instructor_id: 'p2',
        user_id: 'i2',
        learner_points: 170,
        learners: 6,
        rating_sum: 98,
        rating_count: 20,
        first_name: 'Dawit',
      }),
      inst({
        instructor_id: 'p3',
        user_id: 'i3',
        learner_points: 500,
        kyc_status: 'pending',
      }),
      inst({
        instructor_id: 'p4',
        user_id: 'i4',
        learner_points: 400,
        visible: false,
      }),
      inst({ instructor_id: 'p5', user_id: 'i5', learner_points: 0 }),
    ];
    const prisma = {
      $queryRaw: jest
        .fn()
        .mockResolvedValueOnce(rows)
        .mockResolvedValueOnce([{ mean: 4 }]),
    };
    const svc = new LeaderboardService(
      prisma as never,
      new LeaderboardSettings(
        new ConfigService({ LEADERBOARD_CACHE_SECONDS: '0' }),
      ),
    );
    const board = await svc.instructors('month', {
      id: 'i2',
      role: 'instructor',
    });
    expect(board.entries.map((e) => e.instructor_id)).toEqual(['p2', 'p1']);
    expect(board.entries[0]).toMatchObject({
      rank: 1,
      name: 'Dawit Girma',
      avatar: 'hana.png',
      average_rating: 4.9,
      review_count: 20,
      is_me: true,
    });
    expect(JSON.stringify(board)).not.toMatch(/revenue|amount|price|email/);
  });
});
