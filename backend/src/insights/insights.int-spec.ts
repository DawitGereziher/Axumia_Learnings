/**
 * Flags and experiments, daily totals, recommendations and reminders against a real database
 * (phase H).
 *
 *   FINANCE_TEST_DATABASE_URL=postgresql://... npm run test:int
 */
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { FlagsService } from './flags.service';
import { MetricsService } from './metrics.service';
import { NudgesService } from './nudges.service';
import { RecommendationsService } from './recommendations.service';
import { addisDay } from './flags';

const url = process.env.FINANCE_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
const DAY = 86_400_000;

suite(
  'flags, experiments, totals, recommendations and reminders (database)',
  () => {
    let prisma: PrismaService;
    let flags: FlagsService;
    let metrics: MetricsService;
    let nudges: NudgesService;
    let recs: RecommendationsService;
    const tag = randomUUID().slice(0, 8);
    const notices: { user: string; event: string; link?: string | null }[] = [];
    const courses: string[] = [];
    let lessonId: string;
    let admin: string;

    const user = async (extra: Record<string, unknown> = {}) =>
      (
        await prisma.user.create({
          data: {
            id: randomUUID(),
            email: `ins-${randomUUID().slice(0, 6)}-${tag}@example.test`,
            role: 'student',
            is_email_verified: true,
            ...extra,
          },
        })
      ).id;
    const enrol = (userId: string, courseId: string, createdAt = new Date()) =>
      prisma.coursePurchase.create({
        data: {
          user_id: userId,
          course_id: courseId,
          amount_paid: 0,
          created_at: createdAt,
        },
      });

    beforeAll(async () => {
      process.env.DATABASE_URL = url;
      prisma = new PrismaService();
      await prisma.$connect();
      flags = new FlagsService(prisma);
      metrics = new MetricsService(prisma);
      recs = new RecommendationsService(prisma);
      nudges = new NudgesService(prisma, {
        notifyEvent: async (
          u: string,
          event: string,
          _p: unknown,
          link?: string | null,
        ) => {
          notices.push({ user: u, event, link });
        },
      } as never);
      admin = await user({ role: 'admin' });
      const instructor = await user({ role: 'instructor' });
      const profile = await prisma.instructorProfile.create({
        data: { user_id: instructor, kyc_status: 'approved', hourly_rate: 500 },
      });
      for (const name of ['a', 'b', 'c']) {
        const c = await prisma.course.create({
          data: {
            instructor_id: profile.id,
            title: `Course ${name} ${tag}`,
            slug: `course-${name}-${tag}`,
            price: 0,
            status: 'published',
          },
        });
        courses.push(c.id);
      }
      lessonId = (
        await prisma.courseLesson.create({
          data: {
            course_id: courses[0],
            title: 'One',
            position: 1,
            content_type: 'text',
            is_published: true,
          },
        })
      ).id;
    });

    afterAll(async () => {
      await prisma.featureFlag.deleteMany({
        where: { key: { startsWith: `t-${tag}` } },
      });
      await prisma.$disconnect();
    });

    it('gives people experiment versions, records who saw them and counts results', async () => {
      const key = `t-${tag}-home`;
      await expect(
        flags.save(
          key,
          {
            description: 'New home page',
            enabled: true,
            rollout_pct: 100,
            audience: 'all',
            variants: [{ key: 'b', weight: 1 }],
          },
          admin,
        ),
      ).rejects.toThrow(/control/);
      await flags.save(
        key,
        {
          description: 'New home page',
          enabled: true,
          rollout_pct: 100,
          audience: 'all',
          variants: [
            { key: 'control', weight: 50 },
            { key: 'b', weight: 50 },
          ],
          primary_metric: 'lesson_completed',
        },
        admin,
      );
      const people = await Promise.all(
        Array.from({ length: 12 }, () => user()),
      );
      const minor = await user({ age_status: 'minor_consented' });
      const got: Record<string, string> = {};
      for (const p of people) got[p] = (await flags.forUser(p))[key] as string;
      expect((await flags.forUser(minor))[key]).toBe('control');
      expect(
        await prisma.experimentExposure.count({ where: { flag_key: key } }),
      ).toBe(12); // not the minor
      await flags.forUser(people[0]); // seeing it again changes nothing
      expect(
        await prisma.experimentExposure.count({ where: { flag_key: key } }),
      ).toBe(12);

      // One learner in each version finishes a lesson after seeing the experiment.
      const done = ['control', 'b']
        .map((v) => people.find((p) => got[p] === v))
        .filter(Boolean) as string[];
      for (const p of done) {
        const cp = await enrol(p, courses[0]);
        await prisma.lessonProgress.create({
          data: {
            purchase_id: cp.id,
            lesson_id: lessonId,
            completed: true,
            completed_at: new Date(Date.now() + 1000),
          },
        });
      }
      const r = await flags.results(key);
      expect(r.enough_data).toBe(false);
      const total = r.versions.reduce((n, v) => n + v.people, 0);
      expect(total).toBe(12);
      expect(
        r.versions.reduce((n, v) => n + v.metrics.lesson_completed.x, 0),
      ).toBe(done.length);
      expect(
        r.versions.reduce((n, v) => n + v.metrics.course_enrolled.x, 0),
      ).toBe(done.length);

      await expect(
        flags.save(
          key,
          {
            description: 'x',
            enabled: true,
            rollout_pct: 100,
            audience: 'all',
            variants: [
              { key: 'control', weight: 1 },
              { key: 'c', weight: 1 },
            ],
            primary_metric: 'lesson_completed',
          },
          admin,
        ),
      ).rejects.toThrow(/cannot change/);
    });

    it('serves plain features switched on for everyone', async () => {
      await flags.save(
        `t-${tag}-dark`,
        {
          description: 'Dark mode',
          enabled: true,
          rollout_pct: 100,
          audience: 'all',
        },
        admin,
      );
      await flags.save(
        `t-${tag}-half`,
        {
          description: 'Half',
          enabled: true,
          rollout_pct: 50,
          audience: 'all',
        },
        admin,
      );
      const pub = await flags.publicFlags();
      expect(pub[`t-${tag}-dark`]).toBe(true);
      expect(pub[`t-${tag}-half`]).toBeUndefined();
    });

    it('works out daily totals from existing records', async () => {
      const today = addisDay(new Date());
      const before = await metrics.computeDay(today);
      const p = await user();
      await enrol(p, courses[2]);
      const after = await metrics.computeDay(today);
      expect(after.new_users).toBe(before.new_users + 1);
      expect(after.enrolments).toBe(before.enrolments + 1);
      const s = await metrics.series(3);
      expect(s.days.find((d) => d.day === today)?.values.enrolments).toBe(
        after.enrolments,
      );
    });

    it('suggests what learners of the same course also took', async () => {
      const me = await user();
      await enrol(me, courses[0]);
      for (let i = 0; i < 3; i++) {
        const peer = await user();
        await enrol(peer, courses[0]);
        await enrol(peer, courses[1]);
      }
      const r = await recs.forUser(me);
      expect(r.courses[0]).toMatchObject({
        id: courses[1],
        reason: 'also_taken',
      });
      expect(r.courses.some((c) => c.id === courses[0])).toBe(false);
    });

    it('reminds a learner who stopped, once, and not one who is still going', async () => {
      const stopped = await user();
      const going = await user();
      const old = new Date(Date.now() - 10 * DAY);
      const a = await enrol(stopped, courses[1], old);
      await prisma.lessonProgress.create({
        data: {
          purchase_id: a.id,
          lesson_id: lessonId,
          completed: false,
          updated_at: old,
        },
      });
      const b = await enrol(going, courses[1], old);
      await prisma.lessonProgress.create({
        data: { purchase_id: b.id, lesson_id: lessonId, completed: false },
      });

      await nudges.remindLearners();
      const mine = notices.filter((n) => n.event === 'learning_nudge');
      expect(
        mine.some(
          (n) =>
            n.user === stopped && n.link === `/courses/course-b-${tag}/learn`,
        ),
      ).toBe(true);
      expect(mine.some((n) => n.user === going)).toBe(false);
      const count = mine.length;
      await nudges.remindLearners();
      expect(
        notices.filter(
          (n) => n.event === 'learning_nudge' && n.user === stopped,
        ),
      ).toHaveLength(1);
      expect(
        notices.filter((n) => n.event === 'learning_nudge').length,
      ).toBeGreaterThanOrEqual(count);
    });
  },
);
