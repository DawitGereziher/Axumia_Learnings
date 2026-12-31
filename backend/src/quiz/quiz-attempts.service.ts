import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { LearningGateService } from '../learning/learning-gate.service';
import { LearningEventsService } from '../integrations/learning-events.service';
import { MasteryService } from '../mastery/mastery.service';
import { SubmitAttemptDto } from './dto/submit-attempt.dto';
import {
  ATTEMPT_STATUS,
  AnswerKey,
  OptionOrders,
  displayedOptions,
  hasPassed,
  isAnswerCorrect,
  mayReviewAnswers,
  originalOptionIndex,
  planAttempt,
  scorePercent,
} from './grading';

const DEFAULT_GRACE_SECONDS = 30;

type QuizForAttempt = Prisma.QuizGetPayload<{
  include: {
    questions: true;
    lesson: {
      select: {
        id: true;
        course_id: true;
        is_free_preview: true;
        course: { select: { instructor: { select: { user_id: true } } } };
      };
    };
  };
}>;

type AttemptRow = Prisma.QuizAttemptGetPayload<object>;

/** A quiz needs a server-started attempt when it is timed, draws questions or shuffles. */
export function requiresStartedAttempt(quiz: {
  time_limit: number | null;
  questions_per_attempt: number | null;
  shuffle_questions: boolean;
  shuffle_options: boolean;
}): boolean {
  return Boolean(
    (quiz.time_limit && quiz.time_limit > 0) ||
    quiz.questions_per_attempt ||
    quiz.shuffle_questions ||
    quiz.shuffle_options,
  );
}

/**
 * Quiz attempts (phase 4, L-01, L-03, L-05): the server starts and times each attempt, gives
 * out attempt numbers under a lock, and grades against the answer key copied at start.
 */
@Injectable()
export class QuizAttemptsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gate: LearningGateService,
    private readonly config: ConfigService,
    private readonly events: LearningEventsService,
    @Optional() private readonly mastery?: MasteryService,
  ) {}

  private get graceMs(): number {
    const raw = Number(this.config.get('QUIZ_SUBMIT_GRACE_SECONDS'));
    const seconds =
      Number.isFinite(raw) && raw >= 0 && raw <= 600
        ? raw
        : DEFAULT_GRACE_SECONDS;
    return seconds * 1000;
  }

  // ── Access ──────────────────────────────────────────────────────────────────

  private async loadQuiz(quizId: string): Promise<QuizForAttempt> {
    const quiz = await this.prisma.quiz.findUnique({
      where: { id: quizId },
      include: {
        questions: true,
        lesson: {
          select: {
            id: true,
            course_id: true,
            is_free_preview: true,
            course: { select: { instructor: { select: { user_id: true } } } },
          },
        },
      },
    });
    if (!quiz) throw new NotFoundException('Quiz not found');
    return quiz;
  }

  private async hasActivePurchase(
    userId: string,
    courseId: string,
  ): Promise<boolean> {
    const purchase = await this.prisma.coursePurchase.findUnique({
      where: {
        access_revoked_at: null,
        user_id_course_id: { user_id: userId, course_id: courseId },
      },
      select: { id: true },
    });
    return !!purchase;
  }

  /** Enrolment (or staff) check plus the lesson gate. Returns whether the caller is staff. */
  private async assertMayAttempt(
    userId: string,
    quiz: QuizForAttempt,
  ): Promise<boolean> {
    const isInstructor = quiz.lesson.course.instructor?.user_id === userId;
    const isAdmin =
      !isInstructor &&
      (
        await this.prisma.user.findUnique({
          where: { id: userId },
          select: { role: true },
        })
      )?.role === 'admin';
    const isStaff = isInstructor || isAdmin;

    if (!isStaff && !quiz.lesson.is_free_preview) {
      const purchase = await this.prisma.coursePurchase.findUnique({
        where: {
          access_revoked_at: null,
          user_id_course_id: {
            user_id: userId,
            course_id: quiz.lesson.course_id,
          },
        },
        select: { id: true },
      });
      if (!purchase) {
        throw new ForbiddenException('Purchase this course to take this quiz');
      }
    }
    await this.gate.assertUnlocked(
      userId,
      {
        id: quiz.lesson.id,
        course_id: quiz.lesson.course_id,
        is_free_preview: quiz.lesson.is_free_preview,
      },
      isStaff,
    );
    return isStaff;
  }

  private lock(tx: Prisma.TransactionClient, quizId: string, userId: string) {
    return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`quiz-attempt:${quizId}:${userId}`}))`;
  }

  private isPastDeadline(
    attempt: { deadline_at: Date | null },
    now: Date,
  ): boolean {
    return (
      !!attempt.deadline_at &&
      now.getTime() > attempt.deadline_at.getTime() + this.graceMs
    );
  }

  private async closeAsExpired(
    tx: Prisma.TransactionClient,
    attempt: AttemptRow,
    now: Date,
  ) {
    await tx.quizAttempt.updateMany({
      where: { id: attempt.id, status: ATTEMPT_STATUS.IN_PROGRESS },
      data: {
        status: ATTEMPT_STATUS.EXPIRED,
        score: 0,
        passed: false,
        submitted_at: now,
        completed_at: now,
        time_taken: Math.round(
          (now.getTime() - attempt.started_at.getTime()) / 1000,
        ),
      },
    });
  }

  // ── Start ───────────────────────────────────────────────────────────────────

  async start(userId: string, quizId: string) {
    const quiz = await this.loadQuiz(quizId);
    await this.assertMayAttempt(userId, quiz);
    if (quiz.questions.length === 0) {
      throw new BadRequestException('This quiz has no questions yet');
    }
    const attempt = await this.prisma.$transaction((tx) =>
      this.openOrResume(tx, quiz, userId, new Date()),
    );
    return this.attemptView(quiz, attempt, userId);
  }

  private async openOrResume(
    tx: Prisma.TransactionClient,
    quiz: QuizForAttempt,
    userId: string,
    now: Date,
  ): Promise<AttemptRow> {
    await this.lock(tx, quiz.id, userId);

    const open = await tx.quizAttempt.findFirst({
      where: {
        quiz_id: quiz.id,
        user_id: userId,
        status: ATTEMPT_STATUS.IN_PROGRESS,
      },
    });
    if (open) {
      if (!this.isPastDeadline(open, now)) return open;
      await this.closeAsExpired(tx, open, now);
    }

    const agg = await tx.quizAttempt.aggregate({
      where: { quiz_id: quiz.id, user_id: userId },
      _count: { _all: true },
      _max: { attempt_number: true },
    });
    if (quiz.max_attempts > 0 && agg._count._all >= quiz.max_attempts) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'QUIZ_ATTEMPTS_EXHAUSTED',
        message: `You have reached the maximum of ${quiz.max_attempts} attempt(s) for this quiz`,
      });
    }

    const plan = planAttempt(quiz.questions, quiz);
    return tx.quizAttempt.create({
      data: {
        quiz_id: quiz.id,
        user_id: userId,
        status: ATTEMPT_STATUS.IN_PROGRESS,
        attempt_number: (agg._max.attempt_number ?? 0) + 1,
        started_at: now,
        deadline_at:
          quiz.time_limit && quiz.time_limit > 0
            ? new Date(now.getTime() + quiz.time_limit * 60_000)
            : null,
        question_ids: plan.questionIds,
        option_orders: plan.optionOrders as Prisma.InputJsonValue,
        answer_key: plan.answerKey as unknown as Prisma.InputJsonValue,
        score: null,
        passed: null,
        completed_at: null,
      },
    });
  }

  private async attemptView(
    quiz: QuizForAttempt,
    attempt: AttemptRow,
    userId: string,
  ) {
    const orders = (attempt.option_orders ?? {}) as OptionOrders;
    const byId = new Map(quiz.questions.map((q) => [q.id, q]));
    const used = await this.prisma.quizAttempt.count({
      where: { quiz_id: quiz.id, user_id: userId },
    });
    return {
      attempt_id: attempt.id,
      attempt_number: attempt.attempt_number,
      status: attempt.status,
      started_at: attempt.started_at,
      deadline_at: attempt.deadline_at,
      server_time: new Date(),
      time_limit: quiz.time_limit,
      attempts_used: used,
      max_attempts: quiz.max_attempts,
      saved_answers: Object.entries(
        (attempt.saved_answers ?? {}) as Record<string, string>,
      ).map(([question_id, answer]) => ({ question_id, answer })),
      questions: attempt.question_ids
        .map((id) => byId.get(id))
        .filter((q): q is NonNullable<typeof q> => !!q)
        .map((q) => ({
          id: q.id,
          question: q.question,
          type: q.type,
          options: displayedOptions(q.options, orders[q.id]),
          points: q.points,
        })),
    };
  }

  // ── Submit ──────────────────────────────────────────────────────────────────

  async submit(userId: string, quizId: string, dto: SubmitAttemptDto) {
    const quiz = await this.loadQuiz(quizId);
    const isStaff = await this.assertMayAttempt(userId, quiz);
    const now = new Date();

    const outcome = await this.prisma.$transaction(async (tx) => {
      let attempt: AttemptRow | null;
      if (dto.attempt_id) {
        await this.lock(tx, quiz.id, userId);
        attempt = await tx.quizAttempt.findFirst({
          where: { id: dto.attempt_id, quiz_id: quiz.id, user_id: userId },
        });
        if (!attempt) throw new NotFoundException('Attempt not found');
      } else {
        // Older apps submit without starting. That is only safe when nothing is timed,
        // drawn or shuffled, so the questions they saw are the full, ordered list.
        if (requiresStartedAttempt(quiz)) {
          throw new ConflictException({
            statusCode: 409,
            code: 'QUIZ_ATTEMPT_NOT_STARTED',
            message: 'Start the quiz first, then submit that attempt',
          });
        }
        if (quiz.questions.length === 0) {
          throw new BadRequestException('This quiz has no questions yet');
        }
        attempt = await this.openOrResume(tx, quiz, userId, now);
      }

      if (attempt.status !== ATTEMPT_STATUS.IN_PROGRESS) {
        throw new ConflictException({
          statusCode: 409,
          code: 'QUIZ_ATTEMPT_CLOSED',
          message: 'This attempt has already been submitted',
        });
      }

      // Past the time limit, only the answers saved before it count; with none, nothing does
      const lateSaved = this.isPastDeadline(attempt, now)
        ? ((attempt.saved_answers ?? {}) as Record<string, string>)
        : null;
      if (lateSaved && Object.keys(lateSaved).length === 0) {
        await this.closeAsExpired(tx, attempt, now);
        return { attempt, expired: true as const };
      }

      const key = (attempt.answer_key ?? {}) as unknown as AnswerKey;
      const orders = (attempt.option_orders ?? {}) as OptionOrders;
      const submitted = new Map<string, string>();
      if (lateSaved) {
        for (const [qid, answer] of Object.entries(lateSaved)) {
          submitted.set(qid, answer);
        }
      } else {
        for (const a of dto.answers) {
          if (!submitted.has(a.question_id))
            submitted.set(a.question_id, a.answer);
        }
      }

      let earned = 0;
      let total = 0;
      const graded = attempt.question_ids
        .filter((qid) => key[qid])
        .map((qid) => {
          const entry = key[qid];
          const given = submitted.get(qid) ?? '';
          const correct =
            given.trim() !== '' && isAnswerCorrect(entry, given, orders[qid]);
          total += entry.points;
          if (correct) earned += entry.points;
          return {
            question_id: qid,
            stored:
              entry.type === 'text'
                ? given
                : originalOptionIndex(given, orders[qid]),
            shown: given,
            is_correct: correct,
          };
        });

      const score = scorePercent(earned, total);
      const passed = hasPassed(earned, total, quiz.pass_score);
      const closed = await tx.quizAttempt.updateMany({
        where: { id: attempt.id, status: ATTEMPT_STATUS.IN_PROGRESS },
        data: {
          status: ATTEMPT_STATUS.SUBMITTED,
          score,
          passed,
          submitted_at: now,
          completed_at: now,
          time_taken: Math.round(
            (now.getTime() - attempt.started_at.getTime()) / 1000,
          ),
        },
      });
      if (closed.count !== 1) {
        throw new ConflictException({
          statusCode: 409,
          code: 'QUIZ_ATTEMPT_CLOSED',
          message: 'This attempt has already been submitted',
        });
      }
      if (graded.length > 0) {
        await tx.quizAnswer.createMany({
          data: graded.map((g) => ({
            attempt_id: attempt.id,
            question_id: g.question_id,
            answer: g.stored,
            is_correct: g.is_correct,
          })),
        });
      }
      await this.events.quizSubmitted(tx, {
        userId,
        quizId: quiz.id,
        scorePercent: score,
        passed,
        startedAt: attempt.started_at,
        submittedAt: now,
      });
      return {
        attempt,
        expired: false as const,
        fromSaved: !!lateSaved,
        graded,
        earned,
        total,
        score,
        passed,
        key,
        orders,
      };
    });

    // A staff preview (instructor or admin without a purchase of their own) earns no XP (C-12).
    const staffPreview =
      isStaff && !(await this.hasActivePurchase(userId, quiz.lesson.course_id));
    if (!outcome.expired) {
      this.events.nudge();
    }
    if (!outcome.expired && !staffPreview) {
      // Each graded answer moves the learner's mastery of the question's skills (phase A)
      await this.mastery?.fromQuiz(userId, quiz.id, outcome.graded, now);
      await this.events.quizGraded({
        userId,
        quizId: quiz.id,
        scorePercent: outcome.score,
        passed: outcome.passed,
      });
    }
    const used = await this.prisma.quizAttempt.count({
      where: { quiz_id: quiz.id, user_id: userId },
    });
    const attemptsLeft =
      quiz.max_attempts > 0 ? Math.max(0, quiz.max_attempts - used) : null;
    const timeTaken = Math.round(
      (now.getTime() - outcome.attempt.started_at.getTime()) / 1000,
    );

    if (outcome.expired) {
      return {
        attempt_id: outcome.attempt.id,
        status: ATTEMPT_STATUS.EXPIRED,
        expired: true,
        score: 0,
        passed: false,
        pass_score: quiz.pass_score,
        earned: 0,
        total: 0,
        time_taken: timeTaken,
        attempts_left: attemptsLeft,
        review_available: false,
        answers: [],
        message:
          'Time ran out before this attempt was submitted, so it was not graded',
      };
    }

    const reveal = mayReviewAnswers(
      quiz.review_mode,
      outcome.passed,
      attemptsLeft,
    );
    return {
      attempt_id: outcome.attempt.id,
      status: ATTEMPT_STATUS.SUBMITTED,
      expired: false,
      score: outcome.score,
      passed: outcome.passed,
      pass_score: quiz.pass_score,
      earned: outcome.earned,
      total: outcome.total,
      time_taken: timeTaken,
      attempts_left: attemptsLeft,
      review_available: reveal,
      // Time ran out first, so the answers saved before then were graded
      graded_saved_answers: outcome.fromSaved,
      ...(outcome.fromSaved && {
        message:
          'Time ran out before you submitted, so the answers saved before then were graded',
      }),
      answers: reveal
        ? outcome.graded.map((g) => {
            const entry = outcome.key[g.question_id];
            const order = outcome.orders[g.question_id];
            return {
              question_id: g.question_id,
              answer: g.shown,
              is_correct: g.is_correct,
              explanation: entry.explanation,
              correct_answer: shownCorrectAnswer(entry, order),
            };
          })
        : [],
    };
  }

  // ── Saving answers while the attempt is open ────────────────────────────────

  /** Keeps the learner's answers on the open attempt; the last save wins. */
  async saveAnswers(
    userId: string,
    quizId: string,
    attemptId: string,
    answers: { question_id: string; answer: string }[],
  ) {
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, quizId, userId);
      const attempt = await tx.quizAttempt.findFirst({
        where: { id: attemptId, quiz_id: quizId, user_id: userId },
        select: {
          status: true,
          deadline_at: true,
          question_ids: true,
        },
      });
      if (!attempt) throw new NotFoundException('Attempt not found');
      if (attempt.status !== ATTEMPT_STATUS.IN_PROGRESS) {
        throw new ConflictException({
          statusCode: 409,
          code: 'QUIZ_ATTEMPT_CLOSED',
          message: 'This attempt has already been submitted',
        });
      }
      // Saves after the time limit (with no grace) don't count
      if (attempt.deadline_at && now > attempt.deadline_at) {
        throw new ConflictException({
          statusCode: 409,
          code: 'QUIZ_ATTEMPT_EXPIRED',
          message: 'Time is up for this attempt',
        });
      }
      const allowed = new Set(attempt.question_ids);
      const saved: Record<string, string> = {};
      for (const a of answers) {
        if (allowed.has(a.question_id) && a.answer.trim() !== '') {
          saved[a.question_id] = a.answer;
        }
      }
      await tx.quizAttempt.update({
        where: { id: attemptId },
        data: { saved_answers: saved, saved_at: now },
      });
      return { saved: Object.keys(saved).length, saved_at: now };
    });
  }

  // ── History ─────────────────────────────────────────────────────────────────

  async mine(userId: string, quizId: string) {
    const quiz = await this.prisma.quiz.findUnique({
      where: { id: quizId },
      select: { id: true, max_attempts: true, review_mode: true },
    });
    if (!quiz) throw new NotFoundException('Quiz not found');

    const attempts = await this.prisma.quizAttempt.findMany({
      where: { quiz_id: quizId, user_id: userId },
      orderBy: { attempt_number: 'desc' },
      include: { answers: true },
    });
    const attemptsLeft =
      quiz.max_attempts > 0
        ? Math.max(0, quiz.max_attempts - attempts.length)
        : null;
    const everPassed = attempts.some((a) => a.passed);

    return attempts.map((a) => {
      const reveal =
        a.status === ATTEMPT_STATUS.SUBMITTED &&
        mayReviewAnswers(quiz.review_mode, everPassed, attemptsLeft);
      return {
        id: a.id,
        quiz_id: a.quiz_id,
        attempt_number: a.attempt_number,
        status: a.status,
        score: a.score,
        passed: a.passed,
        started_at: a.started_at,
        deadline_at: a.deadline_at,
        submitted_at: a.submitted_at,
        completed_at: a.completed_at,
        time_taken: a.time_taken,
        review_available: reveal,
        answers: reveal
          ? a.answers.map((ans) => ({
              question_id: ans.question_id,
              answer: ans.answer,
              is_correct: ans.is_correct,
            }))
          : [],
      };
    });
  }
}

/** The right answer as the learner saw the options: indexes in shown order, or the text. */
export function shownCorrectAnswer(
  entry: AnswerKey[string],
  order?: number[],
): string {
  if (entry.type === 'text' || !order) return entry.correct;
  if (entry.type === 'multiple_select') {
    return entry.correct
      .split(',')
      .map((c) => order.indexOf(Number(c)))
      .filter((i) => i >= 0)
      .sort((a, b) => a - b)
      .join(',');
  }
  return String(order.indexOf(Number(entry.correct)));
}
