import { NotFoundException } from '@nestjs/common';
import { QaService } from './qa.service';

/** In-memory stand-in for the two tables the toggle touches. */
function fakePrisma(initialUpvotes = 0) {
  const votes = new Set<string>();
  const question = { id: 'q1', upvotes: initialUpvotes };
  const tx = {
    lessonQuestion: {
      findUnique: jest.fn(({ where }) =>
        Promise.resolve(where.id === 'q1' ? { id: 'q1' } : null),
      ),
      findUniqueOrThrow: jest.fn(() =>
        Promise.resolve({ upvotes: question.upvotes }),
      ),
      update: jest.fn(({ data }) => {
        question.upvotes += data.upvotes.increment;
        return Promise.resolve({ upvotes: question.upvotes });
      }),
      updateMany: jest.fn(({ where, data }) => {
        if (question.upvotes > where.upvotes.gt) {
          question.upvotes -= data.upvotes.decrement;
          return Promise.resolve({ count: 1 });
        }
        return Promise.resolve({ count: 0 });
      }),
    },
    lessonQuestionUpvote: {
      deleteMany: jest.fn(({ where }) => {
        const key = `${where.question_id}:${where.user_id}`;
        const had = votes.delete(key);
        return Promise.resolve({ count: had ? 1 : 0 });
      }),
      createMany: jest.fn(({ data }) => {
        const key = `${data[0].question_id}:${data[0].user_id}`;
        if (votes.has(key)) return Promise.resolve({ count: 0 });
        votes.add(key);
        return Promise.resolve({ count: 1 });
      }),
    },
  };
  const prisma = {
    $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
  };
  return { prisma, question, votes };
}

describe('Q&A upvotes (one per user, toggle)', () => {
  it('first call adds a vote, second takes it back', async () => {
    const { prisma, question } = fakePrisma();
    const qa = new QaService(prisma as never);
    await expect(qa.toggleLessonQuestionUpvote('u1', 'q1')).resolves.toEqual({
      question_id: 'q1',
      upvoted: true,
      upvotes: 1,
    });
    await expect(qa.toggleLessonQuestionUpvote('u1', 'q1')).resolves.toEqual({
      question_id: 'q1',
      upvoted: false,
      upvotes: 0,
    });
    expect(question.upvotes).toBe(0);
  });

  it('counts different users separately', async () => {
    const { prisma } = fakePrisma();
    const qa = new QaService(prisma as never);
    await qa.toggleLessonQuestionUpvote('u1', 'q1');
    const res = await qa.toggleLessonQuestionUpvote('u2', 'q1');
    expect(res.upvotes).toBe(2);
  });

  it('never goes below zero', async () => {
    const { prisma, votes } = fakePrisma(0);
    votes.add('q1:u1');
    const qa = new QaService(prisma as never);
    const res = await qa.toggleLessonQuestionUpvote('u1', 'q1');
    expect(res).toMatchObject({ upvoted: false, upvotes: 0 });
  });

  it('404s for a missing question', async () => {
    const { prisma } = fakePrisma();
    const qa = new QaService(prisma as never);
    await expect(
      qa.toggleLessonQuestionUpvote('u1', 'nope'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
