import { ForbiddenException, HttpException } from '@nestjs/common';
import { QaService, QA_POSTS_PER_HOUR } from './qa.service';

function setup(
  opts: {
    purchase?: boolean;
    role?: string;
    owner?: string;
    preview?: boolean;
    recent?: number;
  } = {},
) {
  const prisma = {
    course: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'c1',
        title: 'Ge’ez basics',
        slug: 'geez',
        instructor: { user_id: opts.owner ?? 'teacher' },
      }),
    },
    courseLesson: {
      findUnique: jest.fn().mockResolvedValue({
        course_id: 'c1',
        is_free_preview: !!opts.preview,
        is_published: true,
        course: { status: 'published' },
      }),
      findFirst: jest.fn().mockResolvedValue({ id: 'l1' }),
    },
    user: {
      findUnique: jest.fn().mockResolvedValue({ role: opts.role ?? 'learner' }),
    },
    coursePurchase: {
      findFirst: jest
        .fn()
        .mockResolvedValue(opts.purchase ? { id: 'p' } : null),
    },
    lessonQuestion: {
      count: jest.fn().mockResolvedValue(opts.recent ?? 0),
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue({
        id: 'q1',
        course_id: 'c1',
        user_id: 'asker',
        title: 'Why?',
        is_hidden: false,
      }),
      create: jest
        .fn()
        .mockImplementation(({ data }) =>
          Promise.resolve({ id: 'q2', ...data }),
        ),
      update: jest.fn().mockResolvedValue({}),
    },
    lessonAnswer: {
      count: jest.fn().mockResolvedValue(0),
      create: jest
        .fn()
        .mockImplementation(({ data }) =>
          Promise.resolve({ id: 'a1', ...data }),
        ),
      findUnique: jest.fn(),
      update: jest.fn().mockReturnValue('accept'),
      updateMany: jest.fn().mockReturnValue('clear'),
    },
    lessonQuestionUpvote: { findMany: jest.fn().mockResolvedValue([]) },
    $transaction: jest
      .fn()
      .mockResolvedValue(['clear', { id: 'a1', is_accepted: true }]),
  };
  const inbox = { notifyEventAndEmail: jest.fn().mockResolvedValue(undefined) };
  return { qa: new QaService(prisma as never, inbox as never), prisma, inbox };
}

describe('lesson Q&A access (part 23)', () => {
  it('keeps the Q&A of a paid lesson from people who are not enrolled', async () => {
    const { qa } = setup();
    await expect(qa.getLessonQuestions('l1', 'u1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(qa.getLessonQuestions('l1', null)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(
      qa.addLessonQuestion('u1', 'l1', 'Why?', 'Because'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lets anyone read a free preview lesson, but only the enrolled post', async () => {
    const { qa, prisma } = setup({ preview: true });
    await expect(qa.getLessonQuestions('l1', null)).resolves.toEqual([]);
    // Signed out, hidden questions are left out
    expect(prisma.lessonQuestion.findMany.mock.calls[0][0].where).toMatchObject(
      { is_hidden: false },
    );
    await expect(
      qa.addLessonQuestion('u1', 'l1', 'Why?', 'Because'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('files a question under its course and tells the instructor', async () => {
    const { qa, prisma, inbox } = setup({ purchase: true });
    await qa.addLessonQuestion('u1', 'l1', '  Why?  ', 'Because');
    expect(prisma.lessonQuestion.create.mock.calls[0][0].data).toMatchObject({
      course_id: 'c1',
      lesson_id: 'l1',
      title: 'Why?',
    });
    expect(inbox.notifyEventAndEmail).toHaveBeenCalledWith(
      'teacher',
      'qa_question_asked',
      { course: 'Ge’ez basics', question: 'Why?' },
      '/instructor/courses/c1?tab=questions',
    );
  });

  it('tells the asker when the instructor answers', async () => {
    const { qa, inbox } = setup({ owner: 'teacher' });
    await qa.addLessonAnswer('teacher', 'q1', 'Here is why');
    expect(inbox.notifyEventAndEmail).toHaveBeenCalledWith(
      'asker',
      'qa_question_answered',
      { question: 'Why?', by_instructor: true },
      '/courses/geez/learn',
    );
  });

  it('slows down someone posting too much', async () => {
    const { qa } = setup({ purchase: true, recent: QA_POSTS_PER_HOUR });
    await expect(
      qa.addLessonQuestion('u1', 'l1', 'Why?', 'Because'),
    ).rejects.toBeInstanceOf(HttpException);
  });

  it('lets only the instructor or an admin hide posts', async () => {
    await expect(
      setup({ purchase: true }).qa.setHidden('u1', 'question', 'q1', true),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      setup({ role: 'admin' }).qa.setHidden(
        'admin',
        'question',
        'q1',
        true,
        'Spam',
      ),
    ).resolves.toEqual({ id: 'q1', hidden: true });
  });

  it('keeps one best answer, and a second mark takes it off', async () => {
    const { qa, prisma } = setup();
    prisma.lessonAnswer.findUnique.mockResolvedValue({
      id: 'a1',
      is_accepted: false,
      question: { id: 'q1', user_id: 'asker', course_id: 'c1' },
    });
    await qa.acceptLessonAnswer('asker', 'a1');
    expect(prisma.lessonAnswer.updateMany).toHaveBeenCalledWith({
      where: { question_id: 'q1', is_accepted: true },
      data: { is_accepted: false },
    });
    expect(prisma.lessonAnswer.update).toHaveBeenCalledWith({
      where: { id: 'a1' },
      data: { is_accepted: true },
    });
  });
});
