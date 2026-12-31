/**
 * Skills, mastery and practice against a real PostgreSQL database (phase A).
 *
 *   FINANCE_TEST_DATABASE_URL=postgresql://... npm run test:int
 *
 * Skipped when the variable is unset. Uses fresh ids and slugs only, so it can share a database.
 */
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { LearningGateService } from '../learning/learning-gate.service';
import { QuizAttemptsService } from '../quiz/quiz-attempts.service';
import { learningEventsForTests } from '../integrations/testing';
import { SkillsService } from './skills.service';
import { MasteryService } from './mastery.service';
import { PracticeService } from './practice.service';
import { QuestionBanksService } from './question-banks.service';

const url = process.env.FINANCE_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('mastery and practice (database)', () => {
  let prisma: PrismaService;
  let skills: SkillsService;
  let mastery: MasteryService;
  let practice: PracticeService;
  let banks: QuestionBanksService;
  let attempts: QuizAttemptsService;
  const tag = randomUUID().slice(0, 8);

  let student: string;
  let other: string;
  let instructorUser: string;
  let admin: string;
  let courseId: string;
  let lessonId: string;
  let quizId: string;
  let quizQ: string;
  const skill: Record<string, string> = {};
  const bankQ: Record<string, string[]> = {};

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    const config = new ConfigService({
      NODE_ENV: 'test',
      QUIZ_SUBMIT_GRACE_SECONDS: '30',
      API_PUBLIC_URL: 'https://api.example.test',
      FRONTEND_URL: 'https://learn.example.test',
    });
    skills = new SkillsService(prisma);
    mastery = new MasteryService(prisma, skills);
    practice = new PracticeService(prisma, skills, mastery);
    banks = new QuestionBanksService(prisma);
    const { events } = learningEventsForTests(prisma, config);
    attempts = new QuizAttemptsService(
      prisma,
      new LearningGateService(prisma),
      config,
      events,
      mastery,
    );

    const mkUser = async (role: string) =>
      (
        await prisma.user.create({
          data: {
            id: randomUUID(),
            email: `mastery-${tag}-${role}-${randomUUID().slice(0, 6)}@example.test`,
            role,
            first_name: 'Test',
            last_name: role,
          },
        })
      ).id;
    student = await mkUser('student');
    other = await mkUser('student');
    admin = await mkUser('admin');
    instructorUser = await mkUser('instructor');
    const profile = await prisma.instructorProfile.create({
      data: {
        user_id: instructorUser,
        kyc_status: 'approved',
        hourly_rate: 500,
      },
    });

    // A small map: Maths → Algebra → {linear, quadratic}
    const res = await skills.import([
      {
        slug: `t-${tag}-maths`,
        name: 'Maths',
        subject: `maths-${tag}`,
        grade: 9,
      },
      {
        slug: `t-${tag}-algebra`,
        name: 'Algebra',
        parent_slug: `t-${tag}-maths`,
        subject: `maths-${tag}`,
        grade: 9,
      },
      {
        slug: `t-${tag}-linear`,
        name: 'Linear equations',
        name_am: 'ቀጥተኛ እኩልታዎች',
        parent_slug: `t-${tag}-algebra`,
        subject: `maths-${tag}`,
        grade: 9,
      },
      {
        slug: `t-${tag}-quadratic`,
        name: 'Quadratic equations',
        parent_slug: `t-${tag}-algebra`,
        subject: `maths-${tag}`,
        grade: 9,
      },
    ]);
    expect(res).toEqual({ created: 4, updated: 0 });
    const rows = await prisma.skill.findMany({
      where: { slug: { startsWith: `t-${tag}-` } },
    });
    for (const r of rows) skill[r.slug.replace(`t-${tag}-`, '')] = r.id;

    const course = await prisma.course.create({
      data: {
        instructor_id: profile.id,
        title: `Algebra course ${tag}`,
        slug: `algebra-${tag}`,
        price: 0,
        status: 'published',
      },
    });
    courseId = course.id;
    const lesson = await prisma.courseLesson.create({
      data: {
        course_id: courseId,
        title: 'Solving linear equations',
        position: 1,
        content_type: 'text',
        is_published: true,
      },
    });
    lessonId = lesson.id;
    const quiz = await prisma.quiz.create({
      data: {
        lesson_id: lessonId,
        title: 'Check',
        is_gating: false,
        max_attempts: 0,
        questions: {
          create: [
            {
              question: 'x + 2 = 5. x = ?',
              type: 'multiple_choice',
              options: ['2', '3', '4'],
              correct: '1',
            },
          ],
        },
      },
      include: { questions: true },
    });
    quizId = quiz.id;
    quizQ = quiz.questions[0].id;
    await prisma.coursePurchase.create({
      data: { user_id: student, course_id: courseId, amount_paid: 0 },
    });

    // Practice questions: a public bank (staff) and a course bank (instructor)
    const pub = await banks.create(
      { title: `Grade 9 algebra ${tag}`, status: 'published' },
      { id: admin, role: 'admin' },
    );
    const own = await banks.create(
      { title: `Course bank ${tag}`, status: 'published', course_id: courseId },
      { id: instructorUser, role: 'instructor' },
    );
    const mk = (
      bankId: string,
      skillKey: string,
      n: number,
      actor: { id: string; role: string },
    ) =>
      Promise.all(
        Array.from({ length: n }, (_, i) =>
          banks.addQuestion(
            bankId,
            {
              skill_id: skill[skillKey],
              type: 'multiple_choice',
              stem: `${skillKey} question ${i}`,
              options: ['a', 'b', 'c', 'd'],
              correct: '2',
              explanation: 'Because c',
              difficulty: i - 1,
            },
            actor,
          ),
        ),
      );
    bankQ.linear = (
      await mk(pub.id, 'linear', 4, { id: admin, role: 'admin' })
    ).map((q) => q.id);
    bankQ.quadratic = (
      await mk(own.id, 'quadratic', 4, {
        id: instructorUser,
        role: 'instructor',
      })
    ).map((q) => q.id);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('only the instructor or staff can tag a course, and tags must be real skills', async () => {
    await expect(
      skills.tagLesson(lessonId, [skill.linear], {
        id: other,
        role: 'student',
      }),
    ).rejects.toThrow('Only the course instructor');
    await expect(
      skills.tagLesson(lessonId, [randomUUID()], {
        id: instructorUser,
        role: 'instructor',
      }),
    ).rejects.toThrow('Unknown skill');
    await skills.tagLesson(lessonId, [skill.linear, skill.quadratic], {
      id: instructorUser,
      role: 'instructor',
    });
    await skills.tagQuestion(quizQ, [skill.linear], {
      id: instructorUser,
      role: 'instructor',
    });
    const tags = await skills.courseTags(courseId, {
      id: admin,
      role: 'admin',
    });
    expect(tags.lessons[0].skill_ids.sort()).toEqual(
      [skill.linear, skill.quadratic].sort(),
    );
    expect(tags.lessons[0].quiz?.questions[0].skill_ids).toEqual([
      skill.linear,
    ]);
  });

  it('a graded quiz answer moves mastery of the question skill and is in the event stream', async () => {
    const res = await attempts.submit(student, quizId, {
      answers: [{ question_id: quizQ, answer: '1' }],
    } as never);
    expect(res.passed).toBe(true);
    const m = await prisma.skillMastery.findUnique({
      where: { user_id_skill_id: { user_id: student, skill_id: skill.linear } },
    });
    expect(m?.attempts).toBe(1);
    expect(m!.p_known).toBeGreaterThan(0.2);
    expect(m?.next_review_at).not.toBeNull();
    // Only the question's own skill moves, not every skill of the lesson
    expect(
      await prisma.skillMastery.findUnique({
        where: {
          user_id_skill_id: { user_id: student, skill_id: skill.quadratic },
        },
      }),
    ).toBeNull();
    const events = await prisma.learningEvent.findMany({
      where: { user_id: student, source: 'quiz' },
    });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      item_ref: `quiz:${quizQ}`,
      correct: true,
    });
  });

  it('adaptive practice for the course draws from public and course banks, weak skills first', async () => {
    const s = await practice.start(student, {
      kind: 'adaptive',
      course_id: courseId,
    });
    expect(s.items.length).toBeGreaterThan(0);
    const refs = s.items.map((i) => i.ref);
    expect(refs.some((r) => bankQ.linear.includes(r.slice(5)))).toBe(true);
    expect(refs.some((r) => bankQ.quadratic.includes(r.slice(5)))).toBe(true);
    // No answers are shown before answering online
    expect(s.items[0]).not.toHaveProperty('correct');
  });

  it('a learner without the course cannot practise from its bank', async () => {
    await expect(
      practice.start(other, { kind: 'adaptive', course_id: courseId }),
    ).rejects.toThrow('Course not found');
    const s = await practice.start(other, {
      kind: 'adaptive',
      skill_id: skill.algebra,
    });
    // Only the public bank's linear questions reach a learner who doesn't have the course
    expect(s.items.every((i) => bankQ.linear.includes(i.ref.slice(5)))).toBe(
      true,
    );
  });

  it('offline answers sync once, are graded by the server and keep device time', async () => {
    const s = await practice.start(student, {
      kind: 'adaptive',
      course_id: courseId,
      offline: true,
    });
    // An offline download carries the answers so the phone can give feedback
    expect(s.items[0]).toHaveProperty('correct');
    const first = s.items[0];
    const answeredAt = new Date(Date.now() - 60_000).toISOString();
    const batch = [
      {
        client_id: `c-${tag}-1`,
        ref: first.ref,
        answer: '2',
        answered_at: answeredAt,
      },
    ];
    const r1 = await practice.answer(s.id, student, batch);
    expect(r1.results[0]).toMatchObject({ is_correct: true, duplicate: false });
    const r2 = await practice.answer(s.id, student, batch);
    expect(r2.results[0].duplicate).toBe(true);
    expect(r2.answered).toBe(1);
    // A wrong answer the app marked right is still wrong on the server
    const second = s.items[1];
    const r3 = await practice.answer(s.id, student, [
      { client_id: `c-${tag}-2`, ref: second.ref, answer: '0' },
    ]);
    expect(r3.results[0].is_correct).toBe(false);
    const saved = await prisma.practiceAnswer.findFirst({
      where: { session_id: s.id, client_id: `c-${tag}-1` },
    });
    expect(saved?.answered_at.toISOString()).toBe(answeredAt);
    const done = await practice.finish(s.id, student);
    expect(done.status).toBe('finished');
    await expect(
      practice.answer(s.id, student, [
        {
          client_id: `c-${tag}-3`,
          ref: s.items[2]?.ref ?? first.ref,
          answer: '2',
        },
      ]),
    ).rejects.toThrow('ended');
  });

  it('daily review offers skills the learner has practised', async () => {
    // Make the linear skill due by moving its review into the past
    await prisma.skillMastery.update({
      where: { user_id_skill_id: { user_id: student, skill_id: skill.linear } },
      data: {
        last_seen_at: new Date(Date.now() - 10 * 24 * 3_600_000),
        next_review_at: new Date(Date.now() - 3_600_000),
      },
    });
    const today = await practice.summary(student);
    expect(today.due_skills).toBeGreaterThanOrEqual(1);
    const s = await practice.start(student, { kind: 'review' });
    expect(s.items.some((i) => i.skill_id === skill.linear)).toBe(true);
    // Someone who never practised has nothing to review
    const stranger = await prisma.user.create({
      data: {
        id: randomUUID(),
        email: `mastery-${tag}-new@example.test`,
        role: 'student',
      },
    });
    await expect(
      practice.start(stranger.id, { kind: 'review' }),
    ).rejects.toThrow('Nothing to review');
  });

  it('placement: right answers mark skills known and list lessons to skip', async () => {
    const learner = (
      await prisma.user.create({
        data: {
          id: randomUUID(),
          email: `mastery-${tag}-p@example.test`,
          role: 'student',
        },
      })
    ).id;
    await prisma.coursePurchase.create({
      data: { user_id: learner, course_id: courseId, amount_paid: 0 },
    });
    const s = await practice.start(learner, {
      kind: 'placement',
      course_id: courseId,
    });
    let next = (s as unknown as { next: { ref: string } | null }).next;
    let done: Record<string, unknown> | null = null;
    let guard = 0;
    while (next && guard++ < 20) {
      const r = await practice.placementAnswer(s.id, learner, {
        ref: next.ref,
        answer: '2',
      });
      next = r.next;
      done = r.done as Record<string, unknown> | null;
    }
    expect(done).not.toBeNull();
    expect((done!.known_skill_ids as string[]).sort()).toEqual(
      [skill.linear, skill.quadratic].sort(),
    );
    expect(done!.skippable_lessons).toEqual([
      { id: lessonId, title: 'Solving linear equations' },
    ]);
    expect(done).not.toHaveProperty('placement');
    const mine = await mastery.mine(learner, {});
    expect(mine.skills.map((x) => x.skill_id).sort()).toEqual(
      [skill.linear, skill.quadratic].sort(),
    );
  });

  it('a skill in use is switched off, not deleted', async () => {
    const r = await skills.remove(skill.linear);
    expect(r).toEqual({ deleted: false, deactivated: true });
    await skills.update(skill.linear, { is_active: true });
  });
});
