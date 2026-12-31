/**
 * Cohorts against a real database (phase E).
 *
 *   FINANCE_TEST_DATABASE_URL=postgresql://... npm run test:int
 */
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { CohortsService } from './cohorts.service';

const url = process.env.FINANCE_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('cohorts (database)', () => {
  let prisma: PrismaService;
  let cohorts: CohortsService;
  const tag = randomUUID().slice(0, 8);
  let instructor: { id: string; role: string };
  let learners: { id: string; role: string }[] = [];
  let outsider: { id: string; role: string };
  let courseId: string;
  let lessonId: string;
  let cohortId: string;
  let joinCode: string;
  const notices: { user: string; event: string }[] = [];

  const user = async (
    role = 'student',
    extra: Record<string, unknown> = {},
  ) => {
    const u = await prisma.user.create({
      data: {
        id: randomUUID(),
        email: `cohort-${randomUUID().slice(0, 6)}-${tag}@example.test`,
        role,
        first_name: 'Selam',
        is_email_verified: true,
        ...extra,
      },
    });
    return { id: u.id, role, email: u.email };
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    cohorts = new CohortsService(prisma, {
      notifyEvent: async (user: string, event: string) => {
        notices.push({ user, event });
      },
    } as never);
    instructor = await user('instructor');
    outsider = await user();
    const profile = await prisma.instructorProfile.create({
      data: {
        user_id: instructor.id,
        kyc_status: 'approved',
        hourly_rate: 500,
      },
    });
    const course = await prisma.course.create({
      data: {
        instructor_id: profile.id,
        title: `Physics ${tag}`,
        slug: `physics-${tag}`,
        price: 0,
        status: 'published',
      },
    });
    courseId = course.id;
    lessonId = (
      await prisma.courseLesson.create({
        data: {
          course_id: courseId,
          title: 'Motion',
          position: 1,
          content_type: 'text',
          is_published: true,
        },
      })
    ).id;
    learners = [];
    for (let i = 0; i < 6; i++) {
      const u = await user(
        'student',
        i >= 4 ? { age_status: 'minor_consented' } : {},
      );
      learners.push(u);
      await prisma.coursePurchase.create({
        data: { user_id: u.id, course_id: courseId, amount_paid: 0 },
      });
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('lets the instructor make a cohort and learners join with the code, once and only if enrolled', async () => {
    await expect(
      cohorts.create(outsider, {
        course_id: courseId,
        name: 'x',
        starts_on: '2030-01-01',
        ends_on: '2030-02-01',
      }),
    ).rejects.toThrow('own');
    const c = await cohorts.create(instructor, {
      course_id: courseId,
      name: 'January group',
      starts_on: '2030-01-01',
      ends_on: '2030-03-01',
      capacity: 5,
      status: 'open',
      schedule: [{ week: 1, title: 'Motion', lesson_ids: [lessonId] }],
    });
    cohortId = c.id;
    joinCode = c.join_code;
    for (const l of learners.slice(0, 5)) {
      await cohorts.join(l.id, { join_code: joinCode.toLowerCase() });
    }
    // Joining twice is fine; a sixth learner finds it full; an outsider must enrol first
    await cohorts.join(learners[0].id, { cohort_id: cohortId });
    await expect(
      cohorts.join(learners[5].id, { join_code: joinCode }),
    ).rejects.toThrow('full');
    await expect(
      cohorts.join(outsider.id, { join_code: joinCode }),
    ).rejects.toThrow('Enrol');
    expect((await cohorts.mine(learners[0].id))[0].id).toBe(cohortId);
    // The instructor sees the code; learners see open cohorts without it
    expect((await cohorts.forCourse(instructor, courseId))[0].join_code).toBe(
      joinCode,
    );
    expect(
      (await cohorts.forCourse(learners[0], courseId))[0],
    ).not.toHaveProperty('join_code');
  });

  it('schedules live classes, tells members, hands out the link only in the class window and takes attendance', async () => {
    await expect(
      cohorts.scheduleClass(instructor, cohortId, {
        title: 'Bad',
        starts_at: new Date().toISOString(),
        meeting_link: 'https://evil.example/j/1',
      }),
    ).rejects.toThrow('meeting link');
    const starts = new Date(Date.now() + 10 * 60_000);
    const k = await cohorts.scheduleClass(instructor, cohortId, {
      title: 'Newton’s laws',
      starts_at: starts.toISOString(),
      duration_min: 60,
      meeting_link: 'https://meet.google.com/abc-defg-hij',
    });
    expect(
      notices.filter((n) => n.event === 'cohort_class_scheduled'),
    ).toHaveLength(5);
    await expect(
      cohorts.joinClass(
        learners[0].id,
        k.id,
        new Date(starts.getTime() - 30 * 60_000),
      ),
    ).rejects.toThrow('15 minutes');
    await expect(cohorts.joinClass(outsider.id, k.id)).rejects.toThrow(
      'Join this cohort',
    );
    const j = await cohorts.joinClass(learners[0].id, k.id);
    expect(j.meeting_link).toBe('https://meet.google.com/abc-defg-hij');
    await cohorts.joinClass(learners[0].id, k.id);
    const a = await cohorts.attendance(instructor, k.id);
    expect(a).toMatchObject({ present: 1, members: 5 });
    // Learners don't see the link in the overview; staff do
    const ov = await cohorts.overview(learners[1], cohortId);
    expect(ov.classes[0]).not.toHaveProperty('meeting_link');
    expect(ov.classes[0].joinable).toBe(true);
    expect(
      (await cohorts.overview(instructor, cohortId)).classes[0].meeting_link,
    ).toBeTruthy();
  });

  it('forms study groups that keep under-18s apart, with private posts that drop links', async () => {
    // learners[4] is under 18; let the sixth (also under 18) in by removing someone first
    await cohorts.removeMember(instructor, cohortId, learners[3].id);
    await cohorts.join(learners[5].id, { join_code: joinCode });
    const r = await cohorts.autoGroups(instructor, cohortId, 2);
    expect(r.sizes.reduce((a, b) => a + b, 0)).toBe(5);
    const groups = await prisma.studyGroup.findMany({
      where: { cohort_id: cohortId },
      include: { members: true },
    });
    const minorIds = new Set([learners[4].id, learners[5].id]);
    for (const g of groups) {
      const m = g.members.filter((x) => minorIds.has(x.user_id)).length;
      expect(m === 0 || m === g.members.length).toBe(true);
    }
    const mine = groups.find((g) =>
      g.members.some((m) => m.user_id === learners[0].id),
    )!;
    const p = await cohorts.post(
      learners[0],
      mine.id,
      'See https://x.example and call 0911223344',
    );
    expect(p.body).toContain('[link removed]');
    expect(p.body).toContain('[phone]');
    const stranger = learners.find(
      (l) =>
        l.id !== learners[0].id &&
        !mine.members.some((m) => m.user_id === l.id) &&
        l.id !== learners[3].id,
    )!;
    await expect(cohorts.group(stranger, mine.id)).rejects.toThrow('members');
    await cohorts.reportPost(learners[0], p.id);
    expect(
      (await cohorts.reportedPosts(instructor, cohortId)).map((x) => x.id),
    ).toContain(p.id);
    await cohorts.hidePost(instructor, p.id);
    expect((await cohorts.group(learners[0], mine.id)).posts).toHaveLength(0);
  });

  it('runs peer review: hand in, review anonymously against the rubric, see the average', async () => {
    const a = await cohorts.createAssignment(instructor, cohortId, {
      title: 'Explain inertia',
      instructions: 'Explain inertia with an everyday example.',
      due_at: new Date(Date.now() + 86_400_000).toISOString(),
      reviews_per_submission: 1,
      rubric: [{ criterion: 'Clarity', max: 5 }],
    });
    const [x, y] = [learners[0], learners[1]];
    await expect(cohorts.reviewNext(x.id, a.id)).rejects.toThrow(
      'your own work',
    );
    await cohorts.submit(
      x.id,
      a.id,
      'A bus stops suddenly and passengers lurch forward.',
    );
    await cohorts.submit(
      y.id,
      a.id,
      'A ball keeps rolling on ice because nothing stops it.',
    );
    const rx = await cohorts.reviewNext(x.id, a.id);
    expect(rx.review?.body).toContain('ball');
    expect(rx.review).not.toHaveProperty('user_id');
    // Asking again returns the same open review
    expect((await cohorts.reviewNext(x.id, a.id)).review?.id).toBe(
      rx.review!.id,
    );
    await expect(
      cohorts.saveReview(x.id, rx.review!.id, { scores: { Clarity: 9 } }),
    ).rejects.toThrow('0 to 5');
    await cohorts.saveReview(x.id, rx.review!.id, {
      scores: { Clarity: 4 },
      comment: 'Clear. See www.x.example',
    });
    expect(
      notices.some(
        (n) => n.user === y.id && n.event === 'cohort_review_received',
      ),
    ).toBe(true);
    // y's work has its one review now, so x gets nothing more
    expect((await cohorts.reviewNext(x.id, a.id)).review).toBeNull();
    // Reviewed work can't change any more
    await expect(
      cohorts.submit(y.id, a.id, 'A different answer that is long enough.'),
    ).rejects.toThrow('started reviewing');
    const w = await cohorts.myWork(y.id, a.id);
    expect(w.average).toEqual({ Clarity: 4 });
    expect(w.reviews[0].comment).toContain('[link removed]');
    expect(w.reviews[0]).not.toHaveProperty('reviewer_id');
  });

  it('tracks group challenges from practice answers', async () => {
    const now = new Date();
    await cohorts.createChallenge(instructor, cohortId, {
      title: '3 answers each group',
      goal: 'practice_answers',
      target: 3,
      starts_at: new Date(now.getTime() - 3_600_000).toISOString(),
      ends_at: new Date(now.getTime() + 86_400_000).toISOString(),
    });
    await prisma.learningEvent.createMany({
      data: [1, 2, 3].map(() => ({
        user_id: learners[0].id,
        kind: 'answer',
        source: 'practice',
        skill_ids: [],
        correct: true,
        occurred_at: new Date(now.getTime() - 60_000),
      })),
    });
    const ov = await cohorts.overview(learners[0], cohortId);
    const ch = ov.challenges[0] as {
      groups: { mine: boolean; progress: number; done: boolean }[];
    };
    const mine = ch.groups.find((g) => g.mine)!;
    expect(mine).toMatchObject({ progress: 3, done: true });
    expect(ov.group).not.toBeNull();
    // The cohort starts in 2030, so it is in week 0
    expect(ov.week).toBe(0);
    expect(ov.schedule[0]).toMatchObject({ done: 0, total: 1 });
  });

  it('lets a learner leave, which also takes them out of their group', async () => {
    await cohorts.leave(learners[1].id, cohortId);
    expect(
      await prisma.studyGroupMember.count({
        where: { user_id: learners[1].id },
      }),
    ).toBe(0);
    await expect(cohorts.overview(learners[1], cohortId)).rejects.toThrow(
      'Join this cohort',
    );
  });
});
