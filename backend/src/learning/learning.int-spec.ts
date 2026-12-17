/**
 * Learning and assessment integrity against a real PostgreSQL database (phase 4).
 *
 *   FINANCE_TEST_DATABASE_URL=postgresql://... npm run test:int
 *
 * Skipped when the variable is unset. Inserts rows with fresh ids only, so it can share a database.
 */
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { LearningGateService } from './learning-gate.service';
import { CourseVersionsService } from './course-versions.service';
import { QuizAttemptsService } from '../quiz/quiz-attempts.service';
import { EnrollmentService } from '../courses/enrollment.service';
import { CouponsService } from '../finance/coupons/coupons.service';
import { CertificatesService } from '../certificates/certificates.service';
import { CredentialSignerService } from '../certificates/credential-signer.service';
import { learningEventsForTests } from '../integrations/testing';

const url = process.env.FINANCE_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('learning integrity (database)', () => {
  let prisma: PrismaService;
  let gate: LearningGateService;
  let versions: CourseVersionsService;
  let attempts: QuizAttemptsService;
  let enrollment: EnrollmentService;
  let certificates: CertificatesService;
  const tag = randomUUID().slice(0, 8);

  let student: string;
  let student2: string;
  let admin: string;
  let courseId: string;
  let purchaseId: string;
  let purchase2Id: string;
  const lesson: Record<string, string> = {};
  let quizId: string;
  let q1: string;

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
    gate = new LearningGateService(prisma);
    versions = new CourseVersionsService(prisma);
    const { events } = learningEventsForTests(prisma, config);
    attempts = new QuizAttemptsService(prisma, gate, config, events);
    enrollment = new EnrollmentService(
      prisma,
      new CouponsService(prisma),
      versions,
      gate,
      events,
    );
    certificates = new CertificatesService(
      prisma,
      versions,
      gate,
      new CredentialSignerService(config),
      config,
      events,
    );

    const mkUser = async (role: string) =>
      (
        await prisma.user.create({
          data: {
            id: randomUUID(),
            email: `learn-${tag}-${role}-${randomUUID().slice(0, 6)}@example.test`,
            role,
            first_name: 'Test',
            last_name: role,
          },
        })
      ).id;
    student = await mkUser('student');
    student2 = await mkUser('student');
    admin = await mkUser('admin');
    const instructorUser = await mkUser('instructor');
    const profile = await prisma.instructorProfile.create({
      data: {
        user_id: instructorUser,
        kyc_status: 'approved',
        hourly_rate: 500,
      },
    });
    const course = await prisma.course.create({
      data: {
        instructor_id: profile.id,
        title: `Learning course ${tag}`,
        slug: `learning-${tag}`,
        price: 0,
        status: 'published',
      },
    });
    courseId = course.id;
    const section = await prisma.courseSection.create({
      data: { course_id: courseId, title: 'Part one', position: 1 },
    });
    const mkLesson = async (key: string, position: number, extra: object) => {
      const l = await prisma.courseLesson.create({
        data: {
          course_id: courseId,
          section_id: section.id,
          title: key,
          position,
          ...extra,
        },
      });
      lesson[key] = l.id;
    };
    await mkLesson('intro', 1, { content_type: 'video', duration_s: 600 });
    await mkLesson('check', 2, {
      content_type: 'text',
      requires_progress: false,
    });
    await mkLesson('deep', 3, { content_type: 'video', duration_s: 600 });

    const quiz = await prisma.quiz.create({
      data: {
        lesson_id: lesson.check,
        title: 'Checkpoint',
        pass_score: 100,
        time_limit: 5,
        max_attempts: 2,
        is_gating: true,
        shuffle_options: true,
        questions: {
          create: [
            {
              question: 'Capital?',
              type: 'text',
              options: [],
              correct: 'Addis Ababa',
              position: 1,
            },
            {
              question: 'Pick c',
              type: 'multiple_choice',
              options: ['a', 'b', 'c', 'd'],
              correct: '2',
              position: 2,
            },
          ],
        },
      },
      include: { questions: true },
    });
    quizId = quiz.id;
    q1 = quiz.questions.find((q) => q.type === 'multiple_choice')!.id;

    await versions.recordPublished(courseId, instructorUser);
    const mkPurchase = async (user: string) =>
      (
        await prisma.coursePurchase.create({
          data: {
            user_id: user,
            course_id: courseId,
            amount_paid: 0,
            created_at: new Date(Date.now() - 2 * 60 * 60 * 1000),
          },
        })
      ).id;
    purchaseId = await mkPurchase(student);
    purchase2Id = await mkPurchase(student2);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  const answersFor = (
    view: Awaited<ReturnType<QuizAttemptsService['start']>>,
  ) =>
    view.questions.map((q) => ({
      question_id: q.id,
      answer:
        q.type === 'text' ? ' addis   ababa. ' : String(q.options.indexOf('c')),
    }));

  it('pins a new enrolment to the published version', async () => {
    const p = await prisma.coursePurchase.findUniqueOrThrow({
      where: { id: purchaseId },
    });
    expect(p.course_version).toBe(1);
  });

  it('locks lessons after an unpassed gating quiz', async () => {
    await expect(
      enrollment.updateProgress(student, purchaseId, lesson.deep, 10, 600),
    ).rejects.toMatchObject({ response: { code: 'LESSON_LOCKED' } });
    const locked = await gate.lockedLessonIds(student, courseId);
    expect([...locked]).toEqual([lesson.deep]);
  });

  it('opens one attempt even when started twice at the same time', async () => {
    const [a, b] = await Promise.all([
      attempts.start(student, quizId),
      attempts.start(student, quizId),
    ]);
    expect(a.attempt_id).toBe(b.attempt_id);
    expect(
      await prisma.quizAttempt.count({
        where: { quiz_id: quizId, user_id: student },
      }),
    ).toBe(1);
    expect(a.deadline_at).not.toBeNull();
  });

  it('grades against the key copied at start, then refuses a second submit', async () => {
    const view = await attempts.start(student, quizId);
    // The instructor changes the answer while the learner is mid-attempt
    await prisma.quizQuestion.update({
      where: { id: q1 },
      data: { correct: '0' },
    });
    const result = await attempts.submit(student, quizId, {
      attempt_id: view.attempt_id,
      answers: answersFor(view),
    });
    expect(result).toMatchObject({
      status: 'submitted',
      score: 100,
      passed: true,
    });
    await expect(
      attempts.submit(student, quizId, {
        attempt_id: view.attempt_id,
        answers: answersFor(view),
      }),
    ).rejects.toMatchObject({ response: { code: 'QUIZ_ATTEMPT_CLOSED' } });
    await prisma.quizQuestion.update({
      where: { id: q1 },
      data: { correct: '2' },
    });
  });

  it('unlocks the next lesson and credits only plausible watch time', async () => {
    const first = await enrollment.updateProgress(
      student,
      purchaseId,
      lesson.deep,
      600,
      600,
    );
    expect(first.watched_s).toBe(30);
    expect(first.completed).toBe(false);
    const row = await prisma.lessonProgress.findFirstOrThrow({
      where: { purchase_id: purchaseId, lesson_id: lesson.deep },
    });
    expect(row.rejected_seconds).toBe(570);
  });

  it('scores a late submission as expired', async () => {
    const view = await attempts.start(student2, quizId);
    await prisma.quizAttempt.update({
      where: { id: view.attempt_id },
      data: {
        started_at: new Date(Date.now() - 10 * 60_000),
        deadline_at: new Date(Date.now() - 5 * 60_000),
      },
    });
    const result = await attempts.submit(student2, quizId, {
      attempt_id: view.attempt_id,
      answers: answersFor(view),
    });
    expect(result).toMatchObject({
      status: 'expired',
      score: 0,
      passed: false,
    });
  });

  it('keeps enrolled learners on their version until they upgrade', async () => {
    const added = await prisma.courseLesson.create({
      data: {
        course_id: courseId,
        title: 'bonus',
        position: 9,
        content_type: 'text',
        requires_progress: false,
      },
    });
    expect(await versions.recordPublished(courseId, null)).toBe(2);
    const p = await prisma.coursePurchase.findUniqueOrThrow({
      where: { id: purchaseId },
    });
    const req = await versions.requirementsFor(p);
    expect(req.required).not.toContain(added.id);
    expect(req.newLessons).toEqual([added.id]);
    expect(req.pinnedVersion).toBe(1);
    expect(req.latestVersion).toBe(2);

    expect(
      await enrollment.upgradeCourseVersion(student2, courseId),
    ).toMatchObject({ version: 2 });
    const p2 = await prisma.coursePurchase.findUniqueOrThrow({
      where: { id: purchase2Id },
    });
    expect((await versions.requirementsFor(p2)).required).toContain(added.id);
  });

  it('issues a signed certificate only on claim, and verifies and revokes it', async () => {
    const before = await certificates.getStatus(student, courseId, {
      skipPaceCheck: true,
    });
    expect(before.status).toBe('not_eligible');
    expect(
      await prisma.certificate.count({
        where: { user_id: student, course_id: courseId },
      }),
    ).toBe(0);
    await expect(
      certificates.claim(student, courseId, { skipPaceCheck: true }),
    ).rejects.toMatchObject({
      response: { code: 'CERTIFICATE_NOT_ELIGIBLE' },
    });

    for (const key of ['intro', 'check', 'deep']) {
      await prisma.lessonProgress.upsert({
        where: {
          purchase_id_lesson_id: {
            purchase_id: purchaseId,
            lesson_id: lesson[key],
          },
        },
        create: {
          purchase_id: purchaseId,
          lesson_id: lesson[key],
          completed: true,
          watched_s: 600,
          min_watch_pct: 100,
        },
        update: { completed: true, watched_s: 600, min_watch_pct: 100 },
      });
    }
    const [a, b] = await Promise.all([
      certificates.claim(student, courseId, { skipPaceCheck: true }),
      certificates.claim(student, courseId, { skipPaceCheck: true }),
    ]);
    expect(a.certificate_number).toBe(b.certificate_number);
    expect(a.certificate_number).toMatch(/^AXM-[0-9A-Z]{4}(-[0-9A-Z]{4}){3}$/);
    expect(a.course_version).toBe(1);

    const check = await certificates.verify(a.certificate_number.toLowerCase());
    expect(check).toMatchObject({
      status: 'valid',
      valid: true,
      signature_valid: true,
    });
    const cred = await certificates.credential(a.certificate_number);
    expect(cred.credential).toMatchObject({
      type: ['VerifiableCredential', 'OpenBadgeCredential'],
    });
    expect(JSON.stringify(cred.credential)).not.toContain('@example.test');

    await certificates.revoke(
      admin,
      a.certificate_number,
      'Testing revocation',
    );
    expect(await certificates.verify(a.certificate_number)).toMatchObject({
      status: 'revoked',
      valid: false,
    });
    await expect(
      certificates.claim(student, courseId, { skipPaceCheck: true }),
    ).rejects.toMatchObject({
      response: { code: 'CERTIFICATE_REVOKED' },
    });
  });
});
