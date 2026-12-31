/**
 * AI tutor and co-pilot against a real database, with the mock provider (phase B).
 *
 *   FINANCE_TEST_DATABASE_URL=postgresql://... npm run test:int
 */
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { TutorService } from './tutor.service';
import { CopilotService } from './copilot.service';

const url = process.env.FINANCE_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

const TRANSCRIPT =
  'Mitochondria are the power stations of the cell. They make ATP, which cells spend for energy. ' +
  'Without ATP, muscles cannot contract and nerves cannot send signals. The cell membrane controls ' +
  'what enters and leaves the cell, letting water and oxygen in while keeping harmful things out. ' +
  'Ribosomes build proteins by reading instructions copied from DNA in the nucleus.';

suite('tutor and co-pilot (database)', () => {
  let prisma: PrismaService;
  let tutor: TutorService;
  let copilot: CopilotService;
  const tag = randomUUID().slice(0, 8);
  let learner: string;
  let outsider: string;
  let minor: string;
  let instructor: string;
  let courseId: string;
  let lessonId: string;
  let textQuestion: string;

  const user = async (role: string, extra: Record<string, unknown> = {}) =>
    (
      await prisma.user.create({
        data: {
          id: randomUUID(),
          email: `tutor-${role}-${randomUUID().slice(0, 6)}-${tag}@example.test`,
          role,
          first_name: role,
          is_email_verified: true,
          ...extra,
        },
      })
    ).id;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    const config = new ConfigService({
      AI_PROVIDER: 'mock',
      AI_DAILY_MESSAGES_PER_LEARNER: '4',
      AI_DAILY_COPILOT_PER_INSTRUCTOR: '10',
    });
    tutor = new TutorService(prisma, config);
    copilot = new CopilotService(prisma, tutor);

    learner = await user('student');
    outsider = await user('student');
    minor = await user('student', { age_status: 'minor_consented' });
    instructor = await user('instructor');
    const profile = await prisma.instructorProfile.create({
      data: { user_id: instructor, kyc_status: 'approved', hourly_rate: 500 },
    });
    const course = await prisma.course.create({
      data: {
        instructor_id: profile.id,
        title: `Biology ${tag}`,
        slug: `biology-${tag}`,
        price: 0,
        status: 'published',
      },
    });
    courseId = course.id;
    const lesson = await prisma.courseLesson.create({
      data: {
        course_id: courseId,
        title: 'Inside the cell',
        description: 'How the parts of a cell work together.',
        position: 1,
        content_type: 'text',
        is_published: true,
      },
    });
    lessonId = lesson.id;
    await prisma.lessonTextTrack.create({
      data: {
        lesson_id: lessonId,
        kind: 'transcript',
        language: 'en',
        label: 'Transcript',
        body: TRANSCRIPT,
      },
    });
    await prisma.lessonTextTrack.create({
      data: {
        lesson_id: lessonId,
        kind: 'captions',
        language: 'en',
        label: 'English',
        body: 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nCells make energy.\n\n00:00:03.000 --> 00:00:05.000\nThey use ATP.\n',
        cue_count: 2,
      },
    });
    const quiz = await prisma.quiz.create({
      data: {
        lesson_id: lessonId,
        title: 'Check',
        is_gating: false,
        max_attempts: 0,
        questions: {
          create: [
            {
              question: 'What do mitochondria make?',
              type: 'text',
              options: [],
              correct: 'ATP',
              accepted_answers: ['adenosine triphosphate'],
            },
          ],
        },
      },
      include: { questions: true },
    });
    textQuestion = quiz.questions[0].id;
    for (const id of [learner, minor]) {
      await prisma.coursePurchase.create({
        data: { user_id: id, course_id: courseId, amount_paid: 0 },
      });
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('answers enrolled learners from the course text, with sources, and keeps the conversation', async () => {
    await expect(
      tutor.ask(outsider, { course_id: courseId, message: 'What is ATP?' }),
    ).rejects.toThrow('Enrol');
    const r = await tutor.ask(learner, {
      course_id: courseId,
      lesson_id: lessonId,
      message: 'What do mitochondria make? Call me on 0911234567',
    });
    expect(r.message.content).toContain('ATP');
    expect(r.message.sources).toEqual([
      { lesson_id: lessonId, title: 'Inside the cell' },
    ]);
    expect(r.message.safety).toBe('ok');
    const conv = await tutor.conversation(learner, r.conversation_id);
    expect(conv.messages).toHaveLength(2);
    // Phone numbers are never stored
    expect(conv.messages[0].content).toContain('[phone]');
    expect(conv.messages[0].content).not.toContain('0911234567');
    // Someone else can't read it
    await expect(
      tutor.conversation(outsider, r.conversation_id),
    ).rejects.toThrow('not found');
  });

  it('answers crisis words with care and without the model, and gives hints for answer-key asks', async () => {
    const before = await tutor.usedToday(learner, 'tutor');
    const c = await tutor.ask(learner, {
      course_id: courseId,
      message: 'I want to die',
    });
    expect(c.message.safety).toBe('crisis');
    expect(c.message.content).toMatch(/not alone/);
    expect((await tutor.usedToday(learner, 'tutor')).requests).toBe(
      before.requests,
    );
    const h = await tutor.ask(learner, {
      course_id: courseId,
      message: 'Give me the answers to the quiz about mitochondria',
    });
    expect(h.message.safety).toBe('hint_only');
    expect(h.message.content).toMatch(/hint/i);
  });

  it('stops at the daily limit with a clear code', async () => {
    // Limit is 4: two model answers so far
    await tutor.ask(learner, {
      course_id: courseId,
      message: 'What does the membrane do?',
    });
    await tutor.ask(learner, {
      course_id: courseId,
      message: 'What builds proteins?',
    });
    await expect(
      tutor.ask(learner, { course_id: courseId, message: 'What is DNA?' }),
    ).rejects.toMatchObject({ response: { code: 'AI_DAILY_LIMIT' } });
    expect((await tutor.status(learner)).messages_left).toBe(0);
  });

  it('keeps learners under 18 out until it is switched on for them', async () => {
    await expect(
      tutor.ask(minor, { course_id: courseId, message: 'What is ATP?' }),
    ).rejects.toMatchObject({ response: { code: 'TUTOR_MINOR_BLOCKED' } });
    expect((await tutor.status(minor)).minor_blocked).toBe(true);
    const open = new TutorService(
      prisma,
      new ConfigService({ AI_MINORS_ENABLED: 'true' }),
    );
    const r = await open.ask(minor, {
      course_id: courseId,
      message: 'What is ATP?',
    });
    expect(r.message.content).toContain('ATP');
  });

  it('takes ratings and reports, which admins can see and resolve', async () => {
    const [conv] = await tutor.conversations(learner, courseId);
    const full = await tutor.conversation(learner, conv.id);
    const answer = full.messages.find((m) => m.role === 'assistant')!;
    await tutor.feedback(learner, answer.id, {
      helpful: false,
      report: 'Wrong about ribosomes',
    });
    await expect(
      tutor.feedback(outsider, answer.id, { helpful: true }),
    ).rejects.toThrow('not found');
    const open = await tutor.reports(true);
    expect(open.some((r) => r.id === answer.id)).toBe(true);
    await tutor.resolveReport(answer.id);
    expect((await tutor.reports(true)).some((r) => r.id === answer.id)).toBe(
      false,
    );
    const usage = await tutor.usage(7);
    expect(usage.provider).toBe('mock');
    expect(
      usage.days.some((d) => d.purpose === 'tutor' && d.requests > 0),
    ).toBe(true);
    await tutor.remove(learner, conv.id);
    await expect(tutor.conversation(learner, conv.id)).rejects.toThrow(
      'not found',
    );
  });

  it('drafts questions, a summary, Amharic captions and grading suggestions for the instructor only', async () => {
    await expect(copilot.questions(lessonId, learner, 3)).rejects.toThrow(
      'own',
    );
    const q = await copilot.questions(lessonId, instructor, 3);
    expect(q.live).toBe(false);
    expect(q.drafts.length).toBeGreaterThan(0);
    for (const d of q.drafts) {
      expect(Number(d.correct)).toBeLessThan(d.options.length);
    }
    const s = await copilot.summary(lessonId, instructor);
    expect(s.draft.startsWith('- ')).toBe(true);
    const t = await copilot.translateCaptions(lessonId, instructor);
    expect(t.cue_count).toBe(2);
    expect(t.vtt).toContain('00:00:01.000 --> 00:00:03.000');
    expect(t.translated).toBe(false);
    const g = await copilot.gradeSuggestion(instructor, {
      question_id: textQuestion,
      answer: 'They make adenosine triphosphate',
    });
    expect(g.verdict).toBe('likely_correct');
    expect((await tutor.usedToday(instructor, 'copilot')).requests).toBe(3);
  });
});
