import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsInboxService } from '../notifications/inbox/notifications-inbox.service';

const PERSON = {
  select: { id: true, first_name: true, last_name: true, role: true },
} as const;

/** Most questions and answers one person may post in an hour, across the platform. */
export const QA_POSTS_PER_HOUR = 30;
/** Questions on one page of a course's Q&A. */
export const QA_PAGE_SIZE = 20;

export type QaScope = 'all' | 'unanswered' | 'mine';

interface Access {
  courseId: string;
  /** The course's instructor or an admin: sees hidden posts and may hide or accept */
  staff: boolean;
  /** May post: enrolled, the instructor or an admin */
  canPost: boolean;
}

/**
 * Questions and answers on lessons and on a whole course (platform checklist part 23). Only
 * people who can open the course read or post, except on a published free-preview lesson,
 * which anyone may read. The course's instructor and admins moderate.
 */
@Injectable()
export class QaService {
  constructor(
    private prisma: PrismaService,
    @Optional() private readonly inbox?: NotificationsInboxService,
  ) {}

  // ── Access ──────────────────────────────────────────────────────────────────

  async courseAccess(
    courseId: string,
    userId?: string | null,
  ): Promise<Access> {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true, instructor: { select: { user_id: true } } },
    });
    if (!course) throw new NotFoundException('Course not found');
    if (!userId) return { courseId, staff: false, canPost: false };
    const [user, purchase] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { role: true },
      }),
      this.prisma.coursePurchase.findFirst({
        where: {
          user_id: userId,
          course_id: courseId,
          access_revoked_at: null,
        },
        select: { id: true },
      }),
    ]);
    const staff =
      course.instructor?.user_id === userId || user?.role === 'admin';
    return { courseId, staff, canPost: staff || !!purchase };
  }

  private async lessonAccess(lessonId: string, userId?: string | null) {
    const lesson = await this.prisma.courseLesson.findUnique({
      where: { id: lessonId },
      select: {
        course_id: true,
        is_free_preview: true,
        is_published: true,
        course: { select: { status: true } },
      },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');
    const access = await this.courseAccess(lesson.course_id, userId);
    const openPreview =
      !!lesson.is_free_preview &&
      !!lesson.is_published &&
      lesson.course?.status === 'published';
    return { ...access, canRead: access.canPost || openPreview };
  }

  private async questionAccess(questionId: string, userId: string) {
    const q = await this.prisma.lessonQuestion.findUnique({
      where: { id: questionId },
      select: {
        id: true,
        course_id: true,
        user_id: true,
        title: true,
        is_hidden: true,
      },
    });
    if (!q) throw new NotFoundException('Question not found');
    return { q, access: await this.courseAccess(q.course_id, userId) };
  }

  /** A short limit on posting, so one account can't flood a course. */
  private async assertNotFlooding(userId: string) {
    const since = new Date(Date.now() - 3_600_000);
    const [questions, answers] = await Promise.all([
      this.prisma.lessonQuestion.count({
        where: { user_id: userId, created_at: { gte: since } },
      }),
      this.prisma.lessonAnswer.count({
        where: { user_id: userId, created_at: { gte: since } },
      }),
    ]);
    if (questions + answers >= QA_POSTS_PER_HOUR) {
      throw new HttpException(
        'You have posted a lot in the last hour. Please wait a little before posting again.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private clean(text: string, max: number, what: string): string {
    const t = (text ?? '').trim();
    if (!t) throw new BadRequestException(`${what} can't be empty`);
    if (t.length > max) throw new BadRequestException(`${what} is too long`);
    return t;
  }

  // ── Reading ─────────────────────────────────────────────────────────────────

  /** Hidden posts show only to staff and to their own author. */
  private visible(viewerId: string | null | undefined, staff: boolean) {
    return staff
      ? {}
      : viewerId
        ? { OR: [{ is_hidden: false }, { user_id: viewerId }] }
        : { is_hidden: false };
  }

  private shape<
    T extends { answers: { is_hidden: boolean; user_id: string }[] },
  >(
    q: T,
    viewerId: string | null | undefined,
    staff: boolean,
    upvoted: Set<string>,
    id: string,
  ) {
    return {
      ...q,
      answers: q.answers.filter(
        (a) => staff || !a.is_hidden || a.user_id === viewerId,
      ),
      viewer_upvoted: upvoted.has(id),
      viewer_is_staff: staff,
    };
  }

  /** With a signed-in viewer, each question also says whether they upvoted it. */
  async getLessonQuestions(lessonId: string, viewerId?: string | null) {
    const access = await this.lessonAccess(lessonId, viewerId);
    if (!access.canRead) {
      throw new ForbiddenException(
        'Enrol in this course to read and ask questions',
      );
    }
    const questions = await this.prisma.lessonQuestion.findMany({
      where: { lesson_id: lessonId, ...this.visible(viewerId, access.staff) },
      include: {
        user: PERSON,
        answers: {
          include: { user: PERSON },
          orderBy: [{ is_accepted: 'desc' }, { created_at: 'asc' }],
        },
      },
      orderBy: [{ upvotes: 'desc' }, { created_at: 'desc' }],
      take: 100,
    });
    const mine = viewerId
      ? await this.upvotedQuestionIds(viewerId, { lesson_id: lessonId })
      : new Set<string>();
    return questions.map((q) =>
      this.shape(q, viewerId, access.staff, mine, q.id),
    );
  }

  /** Every question in a course, newest first, one page at a time. */
  async getCourseQuestions(
    courseId: string,
    viewerId: string,
    opts: { scope?: QaScope; lessonId?: string; page?: number },
  ) {
    const access = await this.courseAccess(courseId, viewerId);
    if (!access.canPost) {
      throw new ForbiddenException(
        'Enrol in this course to read and ask questions',
      );
    }
    const page = Math.max(1, opts.page ?? 1);
    const where = {
      course_id: courseId,
      ...(opts.lessonId ? { lesson_id: opts.lessonId } : {}),
      ...(opts.scope === 'mine' ? { user_id: viewerId } : {}),
      ...(opts.scope === 'unanswered'
        ? { answers: { none: { is_hidden: false } } }
        : {}),
      ...this.visible(viewerId, access.staff),
    };
    const [total, questions] = await Promise.all([
      this.prisma.lessonQuestion.count({ where }),
      this.prisma.lessonQuestion.findMany({
        where,
        include: {
          user: PERSON,
          lesson: { select: { id: true, title: true } },
          answers: {
            include: { user: PERSON },
            orderBy: [{ is_accepted: 'desc' }, { created_at: 'asc' }],
          },
        },
        orderBy: { created_at: 'desc' },
        skip: (page - 1) * QA_PAGE_SIZE,
        take: QA_PAGE_SIZE,
      }),
    ]);
    const mine = await this.upvotedQuestionIds(viewerId, {
      course_id: courseId,
    });
    return {
      total,
      page,
      page_size: QA_PAGE_SIZE,
      viewer_is_staff: access.staff,
      questions: questions.map((q) =>
        this.shape(q, viewerId, access.staff, mine, q.id),
      ),
    };
  }

  // ── Posting ─────────────────────────────────────────────────────────────────

  async addLessonQuestion(
    userId: string,
    lessonId: string,
    title: string,
    details: string,
  ) {
    const access = await this.lessonAccess(lessonId, userId);
    return this.createQuestion(userId, access, lessonId, title, details);
  }

  /** A question about the course as a whole, or about one of its lessons. */
  async addCourseQuestion(
    userId: string,
    courseId: string,
    body: { title: string; details: string; lesson_id?: string },
  ) {
    if (body.lesson_id) {
      const lesson = await this.prisma.courseLesson.findFirst({
        where: { id: body.lesson_id, course_id: courseId },
        select: { id: true },
      });
      if (!lesson)
        throw new BadRequestException('That lesson is not in this course');
    }
    const access = await this.courseAccess(courseId, userId);
    return this.createQuestion(
      userId,
      access,
      body.lesson_id ?? null,
      body.title,
      body.details,
    );
  }

  private async createQuestion(
    userId: string,
    access: Access,
    lessonId: string | null,
    title: string,
    details: string,
  ) {
    if (!access.canPost)
      throw new ForbiddenException('Enrol in this course to ask a question');
    await this.assertNotFlooding(userId);
    const question = await this.prisma.lessonQuestion.create({
      data: {
        user_id: userId,
        course_id: access.courseId,
        lesson_id: lessonId,
        title: this.clean(title, 200, 'The title'),
        details: this.clean(details, 5000, 'The question'),
      },
      include: { user: PERSON, answers: true },
    });
    // The instructor hears about each question from a learner
    if (!access.staff) {
      const course = await this.prisma.course.findUnique({
        where: { id: access.courseId },
        select: { title: true, instructor: { select: { user_id: true } } },
      });
      if (course?.instructor?.user_id) {
        await this.inbox
          ?.notifyEventAndEmail(
            course.instructor.user_id,
            'qa_question_asked',
            { course: course.title, question: question.title },
            `/instructor/courses/${access.courseId}?tab=questions`,
          )
          .catch(() => undefined);
      }
    }
    return question;
  }

  async addLessonAnswer(userId: string, questionId: string, answer: string) {
    const { q, access } = await this.questionAccess(questionId, userId);
    if (!access.canPost)
      throw new ForbiddenException('Enrol in this course to answer');
    if (q.is_hidden && !access.staff)
      throw new NotFoundException('Question not found');
    await this.assertNotFlooding(userId);
    const created = await this.prisma.lessonAnswer.create({
      data: {
        user_id: userId,
        question_id: questionId,
        answer: this.clean(answer, 5000, 'The answer'),
      },
      include: { user: PERSON },
    });
    // The person who asked hears about each answer from someone else
    if (q.user_id !== userId) {
      const course = await this.prisma.course.findUnique({
        where: { id: q.course_id },
        select: { slug: true },
      });
      await this.inbox
        ?.notifyEventAndEmail(
          q.user_id,
          'qa_question_answered',
          { question: q.title, by_instructor: access.staff },
          course?.slug ? `/courses/${course.slug}/learn` : null,
        )
        .catch(() => undefined);
    }
    return created;
  }

  // ── Editing and moderation ──────────────────────────────────────────────────

  async editQuestion(
    userId: string,
    questionId: string,
    body: { title?: string; details?: string },
  ) {
    const { q } = await this.questionAccess(questionId, userId);
    if (q.user_id !== userId)
      throw new ForbiddenException('You can only edit your own question');
    return this.prisma.lessonQuestion.update({
      where: { id: questionId },
      data: {
        ...(body.title !== undefined && {
          title: this.clean(body.title, 200, 'The title'),
        }),
        ...(body.details !== undefined && {
          details: this.clean(body.details, 5000, 'The question'),
        }),
        edited_at: new Date(),
      },
      include: { user: PERSON },
    });
  }

  async editAnswer(userId: string, answerId: string, text: string) {
    const ans = await this.prisma.lessonAnswer.findUnique({
      where: { id: answerId },
      select: { user_id: true },
    });
    if (!ans) throw new NotFoundException('Answer not found');
    if (ans.user_id !== userId)
      throw new ForbiddenException('You can only edit your own answer');
    return this.prisma.lessonAnswer.update({
      where: { id: answerId },
      data: {
        answer: this.clean(text, 5000, 'The answer'),
        edited_at: new Date(),
      },
      include: { user: PERSON },
    });
  }

  /** The author, the course's instructor or an admin. */
  async deleteQuestion(userId: string, questionId: string) {
    const { q, access } = await this.questionAccess(questionId, userId);
    if (q.user_id !== userId && !access.staff)
      throw new ForbiddenException('You can only delete your own question');
    await this.prisma.lessonQuestion.delete({ where: { id: questionId } });
    return { deleted: true };
  }

  async deleteAnswer(userId: string, answerId: string) {
    const ans = await this.prisma.lessonAnswer.findUnique({
      where: { id: answerId },
      select: { user_id: true, question: { select: { course_id: true } } },
    });
    if (!ans) throw new NotFoundException('Answer not found');
    if (ans.user_id !== userId) {
      const access = await this.courseAccess(ans.question.course_id, userId);
      if (!access.staff)
        throw new ForbiddenException('You can only delete your own answer');
    }
    await this.prisma.lessonAnswer.delete({ where: { id: answerId } });
    return { deleted: true };
  }

  /** The course's instructor or an admin hides or shows a question or an answer. */
  async setHidden(
    userId: string,
    kind: 'question' | 'answer',
    id: string,
    hidden: boolean,
    reason?: string,
  ) {
    const courseId =
      kind === 'question'
        ? (
            await this.prisma.lessonQuestion.findUnique({
              where: { id },
              select: { course_id: true },
            })
          )?.course_id
        : (
            await this.prisma.lessonAnswer.findUnique({
              where: { id },
              select: { question: { select: { course_id: true } } },
            })
          )?.question.course_id;
    if (!courseId)
      throw new NotFoundException(
        kind === 'question' ? 'Question not found' : 'Answer not found',
      );
    const access = await this.courseAccess(courseId, userId);
    if (!access.staff)
      throw new ForbiddenException(
        "Only the course's instructor can moderate its Q&A",
      );
    const data = {
      is_hidden: hidden,
      hidden_reason: hidden ? reason?.trim().slice(0, 300) || null : null,
    };
    if (kind === 'question')
      await this.prisma.lessonQuestion.update({ where: { id }, data });
    else await this.prisma.lessonAnswer.update({ where: { id }, data });
    return { id, hidden };
  }

  /** One best answer per question; marking it again takes the mark off. */
  async acceptLessonAnswer(userId: string, answerId: string) {
    const ans = await this.prisma.lessonAnswer.findUnique({
      where: { id: answerId },
      include: {
        question: { select: { id: true, user_id: true, course_id: true } },
      },
    });
    if (!ans) throw new NotFoundException('Answer not found');
    const access = await this.courseAccess(ans.question.course_id, userId);
    if (ans.question.user_id !== userId && !access.staff) {
      throw new ForbiddenException(
        'Only question author or instructor can mark best answer',
      );
    }
    const accept = !ans.is_accepted;
    const [, updated] = await this.prisma.$transaction([
      this.prisma.lessonAnswer.updateMany({
        where: { question_id: ans.question.id, is_accepted: true },
        data: { is_accepted: false },
      }),
      this.prisma.lessonAnswer.update({
        where: { id: answerId },
        data: { is_accepted: accept },
      }),
    ]);
    return updated;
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

  /** Question ids the viewer has upvoted, among those that match. */
  async upvotedQuestionIds(
    userId: string,
    question: { lesson_id?: string; course_id?: string },
  ) {
    const votes = await this.prisma.lessonQuestionUpvote.findMany({
      where: { user_id: userId, question },
      select: { question_id: true },
    });
    return new Set(votes.map((v) => v.question_id));
  }
}
