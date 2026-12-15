import { ForbiddenException } from '@nestjs/common';
import { QuizService } from './quiz.service';

function build(gate: { assertUnlocked: jest.Mock }, freePreview = false) {
  const quiz = {
    id: 'qz1',
    lesson_id: 'l2',
    title: 'Quiz',
    description: null,
    pass_score: 70,
    time_limit: null,
    max_attempts: null,
    is_gating: false,
    questions_per_attempt: null,
    shuffle_questions: false,
    shuffle_options: false,
    review_mode: 'after_submit',
    created_at: new Date(),
    updated_at: new Date(),
    questions: [],
    lesson: {
      id: 'l2',
      course_id: 'c1',
      is_free_preview: freePreview,
      course: { instructor: { user_id: 'teacher' } },
    },
  };
  const prisma = {
    quiz: { findUnique: jest.fn().mockResolvedValue(quiz) },
    user: { findUnique: jest.fn().mockResolvedValue({ role: 'student' }) },
    coursePurchase: { findUnique: jest.fn().mockResolvedValue({ id: 'p1' }) },
  };
  return new QuizService(prisma as never, {} as never, gate as never);
}

describe('quiz on a locked lesson (L-09)', () => {
  it('applies the lesson lock to a buyer', async () => {
    const gate = {
      assertUnlocked: jest
        .fn()
        .mockRejectedValue(new ForbiddenException({ code: 'LESSON_LOCKED' })),
    };
    await expect(
      build(gate).getQuizForLesson('l2', 'student1'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(gate.assertUnlocked).toHaveBeenCalledWith('student1', {
      id: 'l2',
      course_id: 'c1',
      is_free_preview: false,
    });
  });

  it('serves the quiz once the lesson is unlocked', async () => {
    const gate = { assertUnlocked: jest.fn().mockResolvedValue(undefined) };
    await expect(
      build(gate).getQuizForLesson('l2', 'student1'),
    ).resolves.toMatchObject({ id: 'qz1' });
  });

  it('free previews are not gated', async () => {
    const gate = { assertUnlocked: jest.fn() };
    await build(gate, true).getQuizForLesson('l2', 'student1');
    expect(gate.assertUnlocked).not.toHaveBeenCalled();
  });
});
