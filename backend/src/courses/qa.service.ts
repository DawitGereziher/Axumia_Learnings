import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class QaService {
  constructor(private prisma: PrismaService) {}

  /** With a signed-in viewer, each question also says whether they upvoted it. */
  async getLessonQuestions(lessonId: string, viewerId?: string | null) {
    const questions = await this.prisma.lessonQuestion.findMany({
      where: { lesson_id: lessonId },
      include: {
        user: { select: { first_name: true, last_name: true, role: true } },
        answers: {
          include: {
            user: { select: { first_name: true, last_name: true, role: true } },
          },
          orderBy: { created_at: 'asc' },
        },
      },
      orderBy: { upvotes: 'desc' },
    });
    if (!viewerId) return questions;
    const mine = await this.upvotedQuestionIds(viewerId, lessonId);
    return questions.map((q) => ({ ...q, viewer_upvoted: mine.has(q.id) }));
  }

  async addLessonQuestion(
    userId: string,
    lessonId: string,
    title: string,
    details: string,
  ) {
    return this.prisma.lessonQuestion.create({
      data: { user_id: userId, lesson_id: lessonId, title, details },
      include: {
        user: { select: { first_name: true, last_name: true, role: true } },
        answers: true,
      },
    });
  }

  async addLessonAnswer(userId: string, questionId: string, answer: string) {
    return this.prisma.lessonAnswer.create({
      data: { user_id: userId, question_id: questionId, answer },
      include: {
        user: { select: { first_name: true, last_name: true, role: true } },
      },
    });
  }

  async acceptLessonAnswer(userId: string, answerId: string) {
    const ans = await this.prisma.lessonAnswer.findUnique({
      where: { id: answerId },
      include: {
        question: {
          include: {
            lesson: { include: { course: { include: { instructor: true } } } },
          },
        },
      },
    });
    if (!ans) throw new NotFoundException('Answer not found');

    const isQuestionAuthor = ans.question.user_id === userId;
    const isInstructor =
      ans.question.lesson.course.instructor.user_id === userId;
    if (!isQuestionAuthor && !isInstructor) {
      throw new ForbiddenException(
        'Only question author or instructor can mark best answer',
      );
    }

    return this.prisma.lessonAnswer.update({
      where: { id: answerId },
      data: { is_accepted: true },
    });
  }

  /**
   * One upvote per user per question: the first call adds the vote, the next takes it back.
   * The unique (question_id, user_id) index settles two calls racing each other.
   */
  async toggleLessonQuestionUpvote(userId: string, questionId: string) {
    return this.prisma.$transaction(async (tx) => {
      const question = await tx.lessonQuestion.findUnique({
        where: { id: questionId },
        select: { id: true },
      });
      if (!question) throw new NotFoundException('Question not found');

      const removed = await tx.lessonQuestionUpvote.deleteMany({
        where: { question_id: questionId, user_id: userId },
      });
      if (removed.count > 0) {
        // Never below zero, whatever the count was before votes were tracked.
        await tx.lessonQuestion.updateMany({
          where: { id: questionId, upvotes: { gt: 0 } },
          data: { upvotes: { decrement: 1 } },
        });
        const after = await tx.lessonQuestion.findUniqueOrThrow({
          where: { id: questionId },
          select: { upvotes: true },
        });
        return {
          question_id: questionId,
          upvoted: false,
          upvotes: after.upvotes,
        };
      }

      const added = await tx.lessonQuestionUpvote.createMany({
        data: [{ question_id: questionId, user_id: userId }],
        skipDuplicates: true,
      });
      const after =
        added.count > 0
          ? await tx.lessonQuestion.update({
              where: { id: questionId },
              data: { upvotes: { increment: 1 } },
              select: { upvotes: true },
            })
          : await tx.lessonQuestion.findUniqueOrThrow({
              where: { id: questionId },
              select: { upvotes: true },
            });
      return { question_id: questionId, upvoted: true, upvotes: after.upvotes };
    });
  }

  /** Question ids on this lesson that the viewer has upvoted. */
  async upvotedQuestionIds(userId: string, lessonId: string) {
    const votes = await this.prisma.lessonQuestionUpvote.findMany({
      where: { user_id: userId, question: { lesson_id: lessonId } },
      select: { question_id: true },
    });
    return new Set(votes.map((v) => v.question_id));
  }
}
