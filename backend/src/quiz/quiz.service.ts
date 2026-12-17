import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CourseVersionsService } from '../learning/course-versions.service';
import { LearningGateService } from '../learning/learning-gate.service';
import { CreateQuizDto } from './dto/create-quiz.dto';
import { UpdateQuizDto } from './dto/update-quiz.dto';
import { CreateQuestionDto } from './dto/create-question.dto';
import { UpdateQuestionDto } from './dto/update-question.dto';
import { QuizPoolSettingsDto } from './dto/quiz-settings.dto';
import { TRUE_FALSE_OPTIONS, questionKeyError } from './grading';
import { requiresStartedAttempt } from './quiz-attempts.service';

/** Pool and review settings from a create or update body, ready for Prisma. */
function poolSettings(dto: QuizPoolSettingsDto) {
  return {
    ...(dto.questions_per_attempt !== undefined && {
      questions_per_attempt: dto.questions_per_attempt,
    }),
    ...(dto.shuffle_questions !== undefined && {
      shuffle_questions: dto.shuffle_questions,
    }),
    ...(dto.shuffle_options !== undefined && {
      shuffle_options: dto.shuffle_options,
    }),
    ...(dto.review_mode !== undefined && { review_mode: dto.review_mode }),
  };
}

/** Checks a question's answer key and normalises true/false options. */
export function checkedQuestion(q: {
  type: string;
  options: string[];
  correct: string;
  accepted_answers: string[];
}) {
  const options =
    q.type === 'true_false'
      ? TRUE_FALSE_OPTIONS
      : q.type === 'text'
        ? []
        : q.options.map((o) => o.trim());
  const accepted =
    q.type === 'text'
      ? q.accepted_answers.map((a) => a.trim()).filter(Boolean)
      : [];
  const error = questionKeyError({
    type: q.type,
    options,
    correct: q.correct,
    accepted_answers: accepted,
  });
  if (error) throw new BadRequestException(error);
  return { options, correct: q.correct.trim(), accepted_answers: accepted };
}

@Injectable()
export class QuizService {
  constructor(
    private prisma: PrismaService,
    private versions: CourseVersionsService,
    private gate: LearningGateService,
  ) {}

  /** Quizzes and their gating flag are part of a course version (phase 4, L-06). */
  private async onCurriculumChanged(lessonId: string, userId: string) {
    const lesson = await this.prisma.courseLesson.findUnique({
      where: { id: lessonId },
      select: { course_id: true, course: { select: { status: true } } },
    });
    if (lesson?.course.status === 'published') {
      await this.versions.recordPublished(lesson.course_id, userId);
    }
  }

  // ─── Ownership helper ────────────────────────────────────────────────────────
  // Confirms the quiz belongs to a lesson in a course owned by the given user.
  // Throws ForbiddenException if the user doesn't own the course.
  async assertOwnsQuiz(quizId: string, userId: string): Promise<void> {
    const quiz = await this.prisma.quiz.findUnique({
      where: { id: quizId },
      include: {
        lesson: {
          include: {
            course: {
              include: { instructor: true },
            },
          },
        },
      },
    });

    if (!quiz) throw new NotFoundException('Quiz not found');

    const instructorUserId = quiz.lesson.course.instructor.user_id;
    const user = await this.prisma.user.findUnique({ where: { id: userId } });

    // Admins can manage any quiz
    if (user?.role === 'admin') return;

    if (instructorUserId !== userId) {
      throw new ForbiddenException('You do not own this quiz');
    }
  }

  // ─── Instructor: Quiz CRUD ────────────────────────────────────────────────────

  async createQuiz(userId: string, dto: CreateQuizDto) {
    // Verify the lesson exists and the user owns its course
    const lesson = await this.prisma.courseLesson.findUnique({
      where: { id: dto.lesson_id },
      include: { course: { include: { instructor: true } } },
    });

    if (!lesson) throw new NotFoundException('Lesson not found');

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (user?.role !== 'admin' && lesson.course.instructor.user_id !== userId) {
      throw new ForbiddenException('You do not own this lesson');
    }

    // A lesson can only have one quiz
    const existing = await this.prisma.quiz.findUnique({
      where: { lesson_id: dto.lesson_id },
    });
    if (existing) throw new ConflictException('This lesson already has a quiz');

    const created = await this.prisma.quiz.create({
      data: {
        lesson_id: dto.lesson_id,
        title: dto.title,
        description: dto.description,
        pass_score: dto.pass_score ?? 70,
        time_limit: dto.time_limit ?? null,
        max_attempts: dto.max_attempts ?? 3,
        is_gating: dto.is_gating ?? true,
        ...poolSettings(dto),
      },
      include: { questions: { orderBy: { position: 'asc' } } },
    });
    await this.onCurriculumChanged(dto.lesson_id, userId);
    return created;
  }

  async updateQuiz(userId: string, quizId: string, dto: UpdateQuizDto) {
    await this.assertOwnsQuiz(quizId, userId);

    const updated = await this.prisma.quiz.update({
      where: { id: quizId },
      data: {
        ...(dto.title !== undefined && { title: dto.title }),
        ...(dto.description !== undefined && { description: dto.description }),
        ...(dto.pass_score !== undefined && { pass_score: dto.pass_score }),
        ...(dto.time_limit !== undefined && { time_limit: dto.time_limit }),
        ...(dto.max_attempts !== undefined && {
          max_attempts: dto.max_attempts,
        }),
        ...(dto.is_gating !== undefined && { is_gating: dto.is_gating }),
        ...poolSettings(dto),
      },
      include: { questions: { orderBy: { position: 'asc' } } },
    });
    if (dto.is_gating !== undefined) {
      await this.onCurriculumChanged(updated.lesson_id, userId);
    }
    return updated;
  }

  async deleteQuiz(userId: string, quizId: string) {
    await this.assertOwnsQuiz(quizId, userId);
    // Cascade in schema deletes questions, attempts, and answers automatically
    const removed = await this.prisma.quiz.delete({ where: { id: quizId } });
    await this.onCurriculumChanged(removed.lesson_id, userId);
    return { message: 'Quiz deleted' };
  }

  // ─── Instructor: Question CRUD ────────────────────────────────────────────────

  async addQuestion(userId: string, quizId: string, dto: CreateQuestionDto) {
    await this.assertOwnsQuiz(quizId, userId);

    // Set position = last question + 1
    const lastQuestion = await this.prisma.quizQuestion.findFirst({
      where: { quiz_id: quizId },
      orderBy: { position: 'desc' },
    });
    const nextPosition = (lastQuestion?.position ?? -1) + 1;

    const key = checkedQuestion({
      type: dto.type,
      options: dto.options ?? [],
      correct: dto.correct,
      accepted_answers: dto.accepted_answers ?? [],
    });

    return this.prisma.quizQuestion.create({
      data: {
        quiz_id: quizId,
        question: dto.question,
        type: dto.type,
        options: key.options,
        correct: key.correct,
        accepted_answers: key.accepted_answers,
        explanation: dto.explanation,
        points: dto.points ?? 1,
        position: nextPosition,
      },
    });
  }

  async updateQuestion(
    userId: string,
    quizId: string,
    questionId: string,
    dto: UpdateQuestionDto,
  ) {
    await this.assertOwnsQuiz(quizId, userId);

    // Ensure the question belongs to this quiz
    const question = await this.prisma.quizQuestion.findFirst({
      where: { id: questionId, quiz_id: quizId },
    });
    if (!question)
      throw new NotFoundException('Question not found in this quiz');

    // Re-check the whole answer key as it will be after the change
    const key = checkedQuestion({
      type: dto.type ?? question.type,
      options: dto.options ?? question.options,
      correct: dto.correct ?? question.correct,
      accepted_answers: dto.accepted_answers ?? question.accepted_answers,
    });

    return this.prisma.quizQuestion.update({
      where: { id: questionId },
      data: {
        ...(dto.question !== undefined && { question: dto.question }),
        ...(dto.type !== undefined && { type: dto.type }),
        options: key.options,
        correct: key.correct,
        accepted_answers: key.accepted_answers,
        ...(dto.explanation !== undefined && { explanation: dto.explanation }),
        ...(dto.points !== undefined && { points: dto.points }),
      },
    });
  }

  async deleteQuestion(userId: string, quizId: string, questionId: string) {
    await this.assertOwnsQuiz(quizId, userId);

    const question = await this.prisma.quizQuestion.findFirst({
      where: { id: questionId, quiz_id: quizId },
    });
    if (!question)
      throw new NotFoundException('Question not found in this quiz');

    await this.prisma.quizQuestion.delete({ where: { id: questionId } });
    return { message: 'Question deleted' };
  }

  // Move a question up or down by swapping positions with its neighbour
  async reorderQuestion(
    userId: string,
    quizId: string,
    questionId: string,
    direction: 'up' | 'down',
  ) {
    await this.assertOwnsQuiz(quizId, userId);

    const questions = await this.prisma.quizQuestion.findMany({
      where: { quiz_id: quizId },
      orderBy: { position: 'asc' },
    });

    const index = questions.findIndex((q) => q.id === questionId);
    if (index === -1) throw new NotFoundException('Question not found');

    const swapIndex = direction === 'up' ? index - 1 : index + 1;
    if (swapIndex < 0 || swapIndex >= questions.length) {
      throw new BadRequestException('Cannot move question in that direction');
    }

    const [current, swap] = [questions[index], questions[swapIndex]];

    // Swap the position values
    await this.prisma.$transaction([
      this.prisma.quizQuestion.update({
        where: { id: current.id },
        data: { position: swap.position },
      }),
      this.prisma.quizQuestion.update({
        where: { id: swap.id },
        data: { position: current.position },
      }),
    ]);

    return { message: 'Order updated' };
  }

  // ─── Instructor: View all attempts ───────────────────────────────────────────

  async getAllAttempts(userId: string, quizId: string) {
    await this.assertOwnsQuiz(quizId, userId);

    return this.prisma.quizAttempt.findMany({
      where: { quiz_id: quizId },
      orderBy: [{ started_at: 'desc' }],
      select: {
        id: true,
        user_id: true,
        attempt_number: true,
        status: true,
        score: true,
        passed: true,
        started_at: true,
        deadline_at: true,
        submitted_at: true,
        completed_at: true,
        time_taken: true,
        answers: true,
      },
    });
  }

  // ─── Get quiz for a lesson ───────────────────────────────────────────────────
  // Returns full quiz with correct answers and explanations for instructors/admins;
  // Sanitizes out answers and explanations for students to prevent cheating.

  async getQuizForLesson(lessonId: string, userId?: string) {
    const quiz = await this.prisma.quiz.findUnique({
      where: { lesson_id: lessonId },
      include: {
        lesson: {
          include: {
            course: {
              include: { instructor: true },
            },
          },
        },
        questions: {
          orderBy: { position: 'asc' },
        },
      },
    });

    if (!quiz) throw new NotFoundException('No quiz for this lesson');

    let isInstructorOrAdmin = false;
    if (userId) {
      const user = await this.prisma.user.findUnique({ where: { id: userId } });
      if (
        user?.role === 'admin' ||
        quiz.lesson.course.instructor.user_id === userId
      ) {
        isInstructorOrAdmin = true;
      }
    }

    if (isInstructorOrAdmin) {
      // Full quiz data for editing in instructor studio
      return quiz;
    }

    // Gate access for non-preview lessons: user must have purchased the course
    if (!quiz.lesson.is_free_preview) {
      if (!userId) {
        throw new ForbiddenException('Purchase this course to take this quiz');
      }
      const purchase = await this.prisma.coursePurchase.findUnique({
        where: {
          access_revoked_at: null,
          user_id_course_id: {
            user_id: userId,
            course_id: quiz.lesson.course_id,
          },
        },
      });
      if (!purchase) {
        throw new ForbiddenException('Purchase this course to take this quiz');
      }
      // The same lock as the lesson itself (L-09): a quiz on a locked lesson stays hidden.
      await this.gate.assertUnlocked(userId, {
        id: quiz.lesson.id,
        course_id: quiz.lesson.course_id,
        is_free_preview: quiz.lesson.is_free_preview,
      });
    }

    // Sanitized quiz data for student quiz player. Timed, drawn or shuffled quizzes send
    // their questions only with a started attempt, so the pool is not exposed up front.
    const mustStart = requiresStartedAttempt(quiz);
    return {
      id: quiz.id,
      lesson_id: quiz.lesson_id,
      title: quiz.title,
      description: quiz.description,
      pass_score: quiz.pass_score,
      time_limit: quiz.time_limit,
      max_attempts: quiz.max_attempts,
      is_gating: quiz.is_gating,
      questions_per_attempt: quiz.questions_per_attempt,
      shuffle_questions: quiz.shuffle_questions,
      shuffle_options: quiz.shuffle_options,
      review_mode: quiz.review_mode,
      requires_start: mustStart,
      question_count: quiz.questions_per_attempt
        ? Math.min(quiz.questions_per_attempt, quiz.questions.length)
        : quiz.questions.length,
      created_at: quiz.created_at,
      updated_at: quiz.updated_at,
      questions: mustStart
        ? []
        : quiz.questions.map((q) => ({
            id: q.id,
            question: q.question,
            type: q.type,
            options: q.options,
            points: q.points,
            position: q.position,
          })),
    };
  }
}
