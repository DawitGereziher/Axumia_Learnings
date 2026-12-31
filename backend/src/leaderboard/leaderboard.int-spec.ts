/**
 * Leaderboards against a real PostgreSQL database (docs/LEADERBOARD.md).
 *
 *   FINANCE_TEST_DATABASE_URL=postgresql://... npm run test:int
 *
 * Skipped when the variable is unset. Inserts rows with fresh ids only and reads each person's own
 * standing, so it can share a database with the other suites.
 */
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { GamificationService } from '../gamification/gamification.service';
import { LeaderboardService } from './leaderboard.service';
import { LeaderboardSettings } from './leaderboard.settings';

const url = process.env.FINANCE_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('leaderboards (database)', () => {
  let prisma: PrismaService;
  let boards: LeaderboardService;
  let gamification: GamificationService;
  const tag = randomUUID().slice(0, 8);

  const ids: Record<string, string> = {};
  let profileId: string;
  let courseId: string;
  let lessonId: string;
  let lesson2Id: string;
  let quizId: string;

  const mkUser = async (
    key: string,
    role = 'student',
    extra: Record<string, unknown> = {},
  ) => {
    const u = await prisma.user.create({
      data: {
        id: randomUUID(),
        email: `lb-${tag}-${key}@example.test`,
        role,
        first_name: key,
        last_name: 'Tester',
        is_email_verified: true,
        ...extra,
      },
    });
    ids[key] = u.id;
    return u.id;
  };

  const purchase = async (userId: string, revoked = false) =>
    prisma.coursePurchase.create({
      data: {
        user_id: userId,
        course_id: courseId,
        amount_paid: 0,
        access_revoked_at: revoked ? new Date() : null,
      },
    });

  const xp = (
    userId: string,
    reason: string,
    amount: number,
    extra: { course_id?: string | null; metadata?: object } = {},
  ) =>
    prisma.xPLog.create({
      data: {
        user_id: userId,
        reason,
        amount,
        course_id: extra.course_id ?? null,
        metadata: extra.metadata ?? {},
      },
    });

  const standing = async (key: string, period = 'week', course?: string) => {
    const me = await boards.me({ id: ids[key], role: 'student' }, course);
    return me.learner.find((s) => s.period === period)!;
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    const settings = new LeaderboardSettings(
      new ConfigService({
        LEADERBOARD_CACHE_SECONDS: '0',
        LEADERBOARD_DAILY_XP_CAP: '500',
        LEADERBOARD_INSTRUCTOR_LEARNER_CAP: '30',
      }),
    );
    boards = new LeaderboardService(prisma, settings);
    gamification = new GamificationService(prisma);

    const teacher = await mkUser('teacher', 'instructor');
    const profile = await prisma.instructorProfile.create({
      data: {
        user_id: teacher,
        kyc_status: 'approved',
        is_active: true,
        hourly_rate: 300,
      },
    });
    profileId = profile.id;
    const course = await prisma.course.create({
      data: {
        instructor_id: profileId,
        title: `Leaderboard course ${tag}`,
        slug: `leaderboard-${tag}`,
        price: 0,
        status: 'published',
      },
    });
    courseId = course.id;
    lessonId = (
      await prisma.courseLesson.create({
        data: { course_id: courseId, title: 'One', position: 1 },
      })
    ).id;
    lesson2Id = (
      await prisma.courseLesson.create({
        data: { course_id: courseId, title: 'Two', position: 2 },
      })
    ).id;
    quizId = (
      await prisma.quiz.create({
        data: { lesson_id: lesson2Id, title: 'Check' },
      })
    ).id;

    await mkUser('steady');
    await mkUser('burst');
    await mkUser('refunded');
    await mkUser('unverified', 'student', { is_email_verified: false });
    await mkUser('shy');
    await mkUser('young', 'student', { age_status: 'minor_consented' });
    await mkUser('cancelled');
    await mkUser('staff', 'admin');
    await mkUser('outsider');
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('records the course of new XP awards', async () => {
    const p = await purchase(ids.steady);
    await prisma.lessonProgress.create({
      data: {
        purchase_id: p.id,
        lesson_id: lessonId,
        completed: true,
        completed_at: new Date(),
      },
    });
    const res = await gamification.awardXP(ids.steady, {
      reason: 'lesson_complete',
      metadata: { lesson_id: lessonId },
    });
    expect(res.awarded).toBeGreaterThan(0);
    const log = await prisma.xPLog.findFirst({
      where: { user_id: ids.steady, reason: 'lesson_complete' },
    });
    expect(log?.course_id).toBe(courseId);
  });

  it('counts period XP, with at most 500 a day on the board', async () => {
    // steady: 20 lesson XP above, plus a 5 XP check-in and 30 from a confirmed session
    await xp(ids.steady, 'daily_checkin', 5);
    const slot = await prisma.availabilitySlot.create({
      data: {
        instructor_id: profileId,
        starts_at: new Date(Date.now() - 3 * 3600_000),
        ends_at: new Date(Date.now() - 2 * 3600_000),
        is_booked: true,
      },
    });
    const booking = await prisma.booking.create({
      data: {
        student_id: ids.steady,
        instructor_id: profileId,
        slot_id: slot.id,
        status: 'completed',
      },
    });
    await xp(ids.steady, 'session_booked', 30, {
      metadata: { booking_id: booking.id },
    });
    expect(await standing('steady')).toMatchObject({
      status: 'ranked',
      xp: 55,
    });

    // burst: 900 XP in one day counts as 500
    await xp(ids.burst, 'daily_checkin', 400);
    await xp(ids.burst, 'streak_bonus', 500);
    const burst = await standing('burst');
    expect(burst.xp).toBe(500);
    // all time obeys the same daily limit
    expect((await standing('burst', 'all')).xp).toBe(500);
  });

  it('drops XP from a refunded course and a cancelled session', async () => {
    await purchase(ids.refunded, true);
    await xp(ids.refunded, 'course_complete', 200, { course_id: courseId });
    expect(await standing('refunded')).toMatchObject({
      status: 'no_xp',
      xp: 0,
    });

    const slot = await prisma.availabilitySlot.create({
      data: {
        instructor_id: profileId,
        starts_at: new Date(Date.now() + 86400_000),
        ends_at: new Date(Date.now() + 90000_000),
      },
    });
    const booking = await prisma.booking.create({
      data: {
        student_id: ids.cancelled,
        instructor_id: profileId,
        slot_id: slot.id,
        status: 'cancelled',
      },
    });
    await xp(ids.cancelled, 'session_booked', 30, {
      metadata: { booking_id: booking.id },
    });
    expect((await standing('cancelled')).xp).toBe(0);
  });

  it('leaves out staff and unverified accounts, and respects privacy choices', async () => {
    await xp(ids.unverified, 'daily_checkin', 40);
    await xp(ids.staff, 'daily_checkin', 40);
    await xp(ids.shy, 'daily_checkin', 60);
    await xp(ids.young, 'daily_checkin', 45);
    await boards.updatePreferences(ids.shy, { learner_visibility: 'hidden' });

    expect((await standing('unverified')).status).toBe('verify_email');
    expect((await standing('staff')).status).toBe('staff');
    const shy = await standing('shy');
    expect(shy.status).toBe('hidden');
    expect(shy.rank).toEqual(expect.any(Number));

    const board = await boards.learners('week', {
      id: ids.young,
      role: 'student',
    });
    const mine = board.entries.find((e) => e.is_me);
    if (mine) {
      // On the first page: shown without name or photo
      expect(mine).toMatchObject({ anonymous: true, name: null, avatar: null });
    } else {
      expect((await standing('young')).status).toBe('ranked');
    }
    const prefs = await boards.getPreferences(ids.young);
    expect(prefs).toMatchObject({
      learner_visibility: 'public',
      effective_learner_visibility: 'anonymous',
      minor_limited: true,
    });
  });

  it('keeps an excluded learner off the board until an admin lifts it', async () => {
    const admin = { id: ids.staff, role: 'admin' };
    await boards.exclude(admin, ids.steady, 'Testing exclusions');
    expect((await standing('steady')).status).toBe('excluded');
    await boards.lift(admin, ids.steady);
    expect((await standing('steady')).status).toBe('ranked');
  });

  it('shows a course board only to its learners and instructor', async () => {
    await expect(
      boards.learners('week', { id: ids.outsider, role: 'student' }, courseId),
    ).rejects.toThrow(/Only learners/);
    const board = await boards.learners(
      'week',
      { id: ids.steady, role: 'student' },
      courseId,
    );
    expect(board.course?.id).toBe(courseId);
    // Only the lesson XP comes from this course
    expect(board.entries.find((e) => e.is_me)?.xp).toBe(20);
    const teacherView = await boards.learners(
      'week',
      { id: ids.teacher, role: 'instructor' },
      courseId,
    );
    expect(teacherView.total_ranked).toBe(1);
  });

  it('scores the instructor on learner outcomes, sessions and Q&A, capped per learner', async () => {
    // steady already finished lesson one and had a completed session above.
    const steadyPurchase = await prisma.coursePurchase.findFirstOrThrow({
      where: { user_id: ids.steady, course_id: courseId },
    });
    await prisma.lessonProgress.create({
      data: {
        purchase_id: steadyPurchase.id,
        lesson_id: lesson2Id,
        completed: true,
        completed_at: new Date(),
      },
    });
    await prisma.quizAttempt.create({
      data: {
        quiz_id: quizId,
        user_id: ids.steady,
        attempt_number: 1,
        status: 'submitted',
        score: 90,
        passed: true,
        submitted_at: new Date(),
      },
    });
    await prisma.coursePurchase.update({
      where: { id: steadyPurchase.id },
      data: { completed_at: new Date(), completion_pct: 100 },
    });
    // A refunded learner's progress doesn't count
    const refunded = await prisma.coursePurchase.findFirstOrThrow({
      where: { user_id: ids.refunded, course_id: courseId },
    });
    await prisma.lessonProgress.create({
      data: {
        purchase_id: refunded.id,
        lesson_id: lessonId,
        completed: true,
        completed_at: new Date(),
      },
    });
    // The instructor answers a learner's question
    const question = await prisma.lessonQuestion.create({
      data: {
        course_id: courseId,
        lesson_id: lessonId,
        user_id: ids.steady,
        title: 'Why?',
        details: 'Explain please',
      },
    });
    await prisma.lessonAnswer.create({
      data: {
        question_id: question.id,
        user_id: ids.teacher,
        answer: 'Because.',
      },
    });
    await prisma.sessionReview.create({
      data: {
        student_id: ids.steady,
        instructor_id: profileId,
        booking_id: (
          await prisma.booking.findFirstOrThrow({
            where: { student_id: ids.steady, instructor_id: profileId },
          })
        ).id,
        overall_rating: 5,
      },
    });

    const me = await boards.me({ id: ids.teacher, role: 'instructor' });
    const month = me.instructor!.find((s) => s.period === 'month')!;
    // steady: 2 lessons (4) + quiz (5) + course (25) + session (15) = 49, capped at 30
    expect(month.breakdown).toMatchObject({
      lessons_completed: 2,
      quiz_first_passes: 1,
      course_completions: 1,
      sessions_delivered: 1,
      questions_answered: 1,
      learners: 1,
      learners_at_cap: 1,
      learner_points: 30,
      learner_points_before_cap: 49,
      answer_points: 3,
      review_count: 1,
    });
    expect(month.status).toBe('ranked');
    expect(month.score).toBeGreaterThan(0);

    const board = await boards.instructors('month', {
      id: ids.teacher,
      role: 'instructor',
    });
    const row = board.entries.find((e) => e.is_me);
    if (row) {
      expect(row).toMatchObject({
        instructor_id: profileId,
        learners: 1,
        course_completions: 1,
        sessions_delivered: 1,
      });
    }

    // Hiding takes the instructor off the board but keeps their private rank
    await boards.updatePreferences(ids.teacher, { instructor_visible: false });
    const hidden = (
      await boards.me({ id: ids.teacher, role: 'instructor' })
    ).instructor!.find((s) => s.period === 'month')!;
    expect(hidden.status).toBe('hidden');
    expect(hidden.rank).toEqual(expect.any(Number));
    const after = await boards.instructors('month');
    expect(after.entries.some((e) => e.instructor_id === profileId)).toBe(
      false,
    );
  });

  it('lists the courses a person can open a board for', async () => {
    const me = await boards.me({ id: ids.teacher, role: 'instructor' });
    expect(me.courses).toEqual([
      expect.objectContaining({ id: courseId, role: 'instructor' }),
    ]);
  });
});
