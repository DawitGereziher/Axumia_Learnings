import { QuizAttemptsService } from './quiz-attempts.service';

/** Submits one open attempt as `userId` and reports whether XP was asked for (C-12). */
async function submitAs(userId: string, hasPurchase: boolean) {
  const quiz = {
    id: 'qz1',
    pass_score: 0,
    max_attempts: 0,
    review_mode: 'after_submit',
    time_limit: null,
    questions_per_attempt: null,
    shuffle_questions: false,
    shuffle_options: false,
    questions: [],
    lesson: {
      id: 'l1',
      course_id: 'c1',
      is_free_preview: false,
      course: { instructor: { user_id: 'teacher' } },
    },
  };
  const attempt = {
    id: 'a1',
    status: 'in_progress',
    deadline_at: null,
    started_at: new Date(Date.now() - 60_000),
    question_ids: [],
    answer_key: {},
    option_orders: {},
  };
  const tx = {
    $executeRaw: jest.fn().mockResolvedValue(1),
    quizAttempt: {
      findFirst: jest.fn().mockResolvedValue(attempt),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    quizAnswer: { createMany: jest.fn() },
  };
  const prisma = {
    quiz: { findUnique: jest.fn().mockResolvedValue(quiz) },
    user: {
      findUnique: jest.fn(({ where }) =>
        Promise.resolve({ role: where.id === 'admin' ? 'admin' : 'student' }),
      ),
    },
    coursePurchase: {
      findUnique: jest
        .fn()
        .mockResolvedValue(hasPurchase ? { id: 'p1' } : null),
    },
    quizAttempt: { count: jest.fn().mockResolvedValue(1) },
    $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
  };
  const gate = { assertUnlocked: jest.fn().mockResolvedValue(undefined) };
  const events = {
    quizSubmitted: jest.fn().mockResolvedValue(undefined),
    quizGraded: jest.fn().mockResolvedValue(undefined),
    nudge: jest.fn(),
  };
  const service = new QuizAttemptsService(
    prisma as never,
    gate as never,
    { get: () => undefined } as never,
    events as never,
  );
  await service.submit(userId, 'qz1', { attempt_id: 'a1', answers: [] });
  return events.quizGraded.mock.calls.length > 0;
}

describe('quiz XP during a staff preview (C-12)', () => {
  it('awards nothing to the course instructor', async () => {
    await expect(submitAs('teacher', false)).resolves.toBe(false);
  });

  it('awards nothing to an admin previewing the course', async () => {
    await expect(submitAs('admin', false)).resolves.toBe(false);
  });

  it('still grades an admin who bought the course like any learner', async () => {
    await expect(submitAs('admin', true)).resolves.toBe(true);
  });

  it('still grades a learner', async () => {
    await expect(submitAs('student', true)).resolves.toBe(true);
  });
});
