import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Prisma } from '@prisma/client';
import type { Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { LtiScoresService } from '../lti/lti-scores.service';
import {
  QUEUE_INTEGRATIONS,
  JOB_INTEGRATIONS_DRAIN,
} from '../queue/queue.constants';
import { XapiService } from './xapi.service';
import { GamificationService } from '../gamification/gamification.service';
import * as X from './xapi-statements';
import { MasteryService } from '../mastery/mastery.service';

type Db = PrismaService | Prisma.TransactionClient;

/**
 * One place where learning events leave Axumia: each event becomes xAPI statements and, for
 * learners who came from an LMS, a gradebook score. Callers pass their transaction when they have
 * one, so the record is written with the change itself.
 */
@Injectable()
export class LearningEventsService {
  private readonly logger = new Logger(LearningEventsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly xapi: XapiService,
    private readonly scores: LtiScoresService,
    @InjectQueue(QUEUE_INTEGRATIONS) private readonly queue: Queue,
    private readonly gamification: GamificationService,
    @Optional() private readonly mastery?: MasteryService,
  ) {}

  /** Asks the worker to send soon. Duplicate nudges collapse into one job. */
  nudge(): void {
    this.queue
      .add(
        JOB_INTEGRATIONS_DRAIN,
        {},
        { jobId: 'integrations-drain-soon', delay: 2000 },
      )
      .catch((err: Error) =>
        this.logger.debug(`Could not queue integrations drain: ${err.message}`),
      );
  }

  private ctx(
    userId: string,
    registration: string | null,
    at?: Date,
  ): X.XapiContextInput {
    return { homePage: this.xapi.homePage(), userId, registration, at };
  }

  /** Runs an event outside any transaction; a failure is logged and never breaks the learner's action. */
  private async safely(name: string, fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
      this.nudge();
    } catch (err) {
      this.logger.error(
        `Recording ${name} failed`,
        err instanceof Error ? err.stack : String(err),
      );
    }
  }

  async lessonCompleted(input: {
    userId: string;
    purchaseId: string;
    lessonId: string;
  }) {
    // XP is earned on the server, so it doesn't depend on which app the learner uses.
    await this.gamification.awardFromServer(input.userId, {
      reason: 'lesson_complete',
      metadata: { lesson_id: input.lessonId },
    });
    // The first lesson finished each day also counts as the day's check-in.
    await this.gamification.awardFromServer(input.userId, {
      reason: 'daily_checkin',
    });
    // Into the learning event stream, with the lesson's skills (phase A)
    await this.mastery?.fromLesson(input.userId, input.lessonId);
    await this.safely('lesson completion', async () => {
      const lesson = await this.prisma.courseLesson.findUnique({
        where: { id: input.lessonId },
        select: {
          id: true,
          title: true,
          course: { select: { id: true, title: true } },
        },
      });
      if (!lesson) return;
      await this.xapi.record(
        this.prisma,
        [
          X.lessonCompleted(
            this.ctx(input.userId, input.purchaseId),
            lesson.course,
            lesson,
          ),
        ],
        { userId: input.userId, courseId: lesson.course.id },
      );
    });
  }

  async courseProgress(input: {
    userId: string;
    purchaseId: string;
    courseId: string;
    percent: number;
    previousPercent: number;
    completedNow: boolean;
  }) {
    if (input.completedNow) {
      await this.gamification.awardFromServer(input.userId, {
        reason: 'course_complete',
        metadata: { course_id: input.courseId },
      });
    }
    if (input.percent === input.previousPercent && !input.completedNow) return;
    await this.safely('course progress', async () => {
      const course = await this.prisma.course.findUnique({
        where: { id: input.courseId },
        select: { id: true, title: true },
      });
      if (!course) return;
      const ctx = this.ctx(input.userId, input.purchaseId);
      const statements = [X.courseProgressed(ctx, course, input.percent)];
      if (input.completedNow) statements.push(X.courseCompleted(ctx, course));
      await this.xapi.record(this.prisma, statements, {
        userId: input.userId,
        courseId: course.id,
      });
      await this.scores.queueFor(this.prisma, input.userId, course.id);
    });
  }

  /** Called after a quiz submission is saved: XP for a pass, or more for a perfect score. */
  async quizGraded(input: {
    userId: string;
    quizId: string;
    scorePercent: number;
    passed: boolean;
  }) {
    if (!input.passed) return;
    await this.gamification.awardFromServer(input.userId, {
      reason: input.scorePercent >= 100 ? 'quiz_perfect' : 'quiz_passed',
      metadata: { quiz_id: input.quizId },
    });
  }

  /** Called inside the quiz submission transaction. */
  async quizSubmitted(
    db: Db,
    input: {
      userId: string;
      quizId: string;
      scorePercent: number;
      passed: boolean;
      startedAt: Date;
      submittedAt: Date;
    },
  ) {
    const quiz = await db.quiz.findUnique({
      where: { id: input.quizId },
      select: {
        id: true,
        title: true,
        lesson: {
          select: {
            id: true,
            title: true,
            course: { select: { id: true, title: true } },
          },
        },
      },
    });
    if (!quiz) return;
    const course = quiz.lesson.course;
    const purchase = await db.coursePurchase.findUnique({
      where: {
        user_id_course_id: { user_id: input.userId, course_id: course.id },
      },
      select: { id: true },
    });
    await this.xapi.record(
      db,
      X.quizResult(
        this.ctx(input.userId, purchase?.id ?? null, input.submittedAt),
        course,
        quiz.lesson,
        quiz,
        {
          scorePercent: input.scorePercent,
          passed: input.passed,
          durationS:
            (input.submittedAt.getTime() - input.startedAt.getTime()) / 1000,
        },
      ),
      { userId: input.userId, courseId: course.id },
    );
    await this.scores.queueFor(db, input.userId, course.id);
  }

  async certificateEarned(input: {
    userId: string;
    courseId: string;
    certificateNumber: string;
  }) {
    await this.safely('certificate', async () => {
      const course = await this.prisma.course.findUnique({
        where: { id: input.courseId },
        select: { id: true, title: true },
      });
      if (!course) return;
      const purchase = await this.prisma.coursePurchase.findUnique({
        where: {
          user_id_course_id: { user_id: input.userId, course_id: course.id },
        },
        select: { id: true },
      });
      await this.xapi.record(
        this.prisma,
        [
          X.certificateEarned(
            this.ctx(input.userId, purchase?.id ?? null),
            course,
            input.certificateNumber,
          ),
        ],
        { userId: input.userId, courseId: course.id },
      );
    });
  }
}
