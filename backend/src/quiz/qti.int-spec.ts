/**
 * QTI import and export against a real PostgreSQL database (phase 5, I-04).
 *
 *   FINANCE_TEST_DATABASE_URL=postgresql://... npm run test:int
 */
import { randomUUID } from 'crypto';
import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { LearningGateService } from '../learning/learning-gate.service';
import { CourseVersionsService } from '../learning/course-versions.service';
import { QuizService } from './quiz.service';
import { QtiService } from './qti.service';
import { makeZip } from '../packages/zip-writer';

const url = process.env.FINANCE_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('QTI exchange (database)', () => {
  let prisma: PrismaService;
  let qti: QtiService;
  let owner: string;
  let stranger: string;
  let sourceQuiz: string;
  let targetQuiz: string;
  const tag = randomUUID().slice(0, 8);
  const dir = mkdtempSync(join(tmpdir(), 'qti-int-'));

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    qti = new QtiService(
      prisma,
      new QuizService(
        prisma,
        new CourseVersionsService(prisma),
        new LearningGateService(prisma),
      ),
    );
    const mkUser = async (role: string) =>
      (
        await prisma.user.create({
          data: {
            id: randomUUID(),
            email: `qti-${tag}-${role}-${randomUUID().slice(0, 6)}@example.test`,
            role,
            first_name: 'Test',
            last_name: role,
          },
        })
      ).id;
    owner = await mkUser('instructor');
    stranger = await mkUser('instructor');
    const profile = await prisma.instructorProfile.create({
      data: { user_id: owner, kyc_status: 'approved', hourly_rate: 500 },
    });
    const course = await prisma.course.create({
      data: {
        instructor_id: profile.id,
        title: `QTI ${tag}`,
        slug: `qti-${tag}`,
        price: 0,
        status: 'draft',
      },
    });
    const section = await prisma.courseSection.create({
      data: { course_id: course.id, title: 'One', position: 1 },
    });
    const mkQuiz = async (title: string, position: number) => {
      const lesson = await prisma.courseLesson.create({
        data: {
          course_id: course.id,
          section_id: section.id,
          title,
          position,
          content_type: 'text',
        },
      });
      return (
        await prisma.quiz.create({ data: { lesson_id: lesson.id, title } })
      ).id;
    };
    sourceQuiz = await mkQuiz('Source', 1);
    targetQuiz = await mkQuiz('Target', 2);
    await prisma.quizQuestion.createMany({
      data: [
        {
          quiz_id: sourceQuiz,
          question: 'Pick B',
          type: 'multiple_choice',
          options: ['A', 'B', 'C'],
          correct: '1',
          explanation: 'B it is.',
          points: 2,
          position: 0,
        },
        {
          quiz_id: sourceQuiz,
          question: 'Water is wet.',
          type: 'true_false',
          options: ['True', 'False'],
          correct: '0',
          position: 1,
        },
        {
          quiz_id: sourceQuiz,
          question: 'Say hello',
          type: 'text',
          options: [],
          correct: 'hello',
          accepted_answers: ['hi'],
          position: 2,
        },
      ],
    });
    await prisma.quizQuestion.create({
      data: {
        quiz_id: targetQuiz,
        question: 'Already here',
        type: 'text',
        options: [],
        correct: 'yes',
        position: 0,
      },
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('exports a quiz and imports it into another, after the questions already there', async () => {
    const { filename, zip } = await qti.exportQuiz(owner, sourceQuiz);
    expect(filename).toBe('source-qti3.zip');
    const path = join(dir, 'export.zip');
    writeFileSync(path, zip);
    const result = await qti.importFile(owner, targetQuiz, path);
    expect(result).toEqual({ imported: 3, skipped: [] });
    const rows = await prisma.quizQuestion.findMany({
      where: { quiz_id: targetQuiz },
      orderBy: { position: 'asc' },
    });
    expect(
      rows.map((r) => [r.position, r.question, r.type, r.correct, r.points]),
    ).toEqual([
      [0, 'Already here', 'text', 'yes', 1],
      [1, 'Pick B', 'multiple_choice', '1', 2],
      [2, 'Water is wet.', 'true_false', '0', 1],
      [3, 'Say hello', 'text', 'hello', 1],
    ]);
    expect(rows[1].explanation).toBe('B it is.');
    expect(rows[3].accepted_answers).toEqual(['hi']);
  });

  it('refuses a quiz that is not theirs', async () => {
    await expect(qti.exportQuiz(stranger, sourceQuiz)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    const path = join(dir, 'x.xml');
    writeFileSync(path, '<x/>');
    await expect(
      qti.importFile(stranger, targetQuiz, path),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('reports a file that is not a QTI item and adds nothing', async () => {
    const path = join(dir, 'empty.xml');
    writeFileSync(path, '<?xml version="1.0"?><notes/>');
    await expect(qti.importFile(owner, targetQuiz, path)).resolves.toEqual({
      imported: 0,
      skipped: [
        {
          file: 'item.xml',
          identifier: null,
          reason: 'Not an assessment item.',
        },
      ],
    });
  });

  it('answers a zip with no QTI items with a clear 400', async () => {
    const path = join(dir, 'empty.zip');
    writeFileSync(
      path,
      makeZip([{ name: 'readme.txt', data: Buffer.from('hi') }]),
    );
    const err = await qti
      .importFile(owner, targetQuiz, path)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect((err as BadRequestException).getResponse()).toMatchObject({
      code: 'NO_ITEMS',
    });
  });
});
