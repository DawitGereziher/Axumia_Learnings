import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { LtiServicesClient } from './lti-services.service';
import { buildScore } from './lti-messages';

type Db = PrismaService | Prisma.TransactionClient;

const MAX_ATTEMPTS = 10;

/** Back-off between tries: 1, 2, 4 … minutes, at most 6 hours. */
export function retryDelayMs(attempts: number): number {
  return Math.min(6 * 60 * 60 * 1000, 60_000 * 2 ** Math.max(0, attempts - 1));
}

/**
 * Sends learners' results back to the LMS gradebook (AGS). A change in progress queues a score in
 * lti_score_outbox inside the caller's transaction; the integrations worker posts it.
 *
 * What is sent: for a link to a course, the course completion percentage (Completed once the course
 * is complete); for a link to a quiz lesson, the learner's best submitted score; for a link to a
 * package or other lesson, 100 when the lesson is complete.
 */
@Injectable()
export class LtiScoresService {
  private readonly logger = new Logger(LtiScoresService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly client: LtiServicesClient,
  ) {}

  /** Queues a fresh score on every gradebook link of this learner in this course. */
  async queueFor(db: Db, userId: string, courseId: string): Promise<number> {
    const links = await db.ltiGradeLink.findMany({
      where: {
        user_id: userId,
        resourceLink: { course_id: courseId, lineitem_url: { not: null } },
      },
      include: {
        resourceLink: { select: { course_id: true, lesson_id: true } },
      },
    });
    for (const link of links) {
      const result = await this.resultFor(
        db,
        userId,
        courseId,
        link.resourceLink.lesson_id,
      );
      const payload = buildScore({ platformSub: link.platform_sub, ...result });
      // A newer score replaces any older one still waiting, so only the latest is sent.
      await db.ltiScoreOutbox.deleteMany({
        where: { grade_link_id: link.id, status: 'pending' },
      });
      await db.ltiScoreOutbox.create({
        data: {
          grade_link_id: link.id,
          payload: payload as unknown as Prisma.InputJsonValue,
        },
      });
    }
    return links.length;
  }

  private async resultFor(
    db: Db,
    userId: string,
    courseId: string,
    lessonId: string | null,
  ): Promise<{ percent: number | null; completed: boolean }> {
    const purchase = await db.coursePurchase.findUnique({
      where: { user_id_course_id: { user_id: userId, course_id: courseId } },
      select: { id: true, completion_pct: true, completed_at: true },
    });
    if (!lessonId) {
      return {
        percent: purchase?.completion_pct ?? 0,
        completed: !!purchase?.completed_at,
      };
    }
    const quiz = await db.quiz.findUnique({
      where: { lesson_id: lessonId },
      select: { id: true },
    });
    if (quiz) {
      const best = await db.quizAttempt.findFirst({
        where: { quiz_id: quiz.id, user_id: userId, status: 'submitted' },
        orderBy: [{ score: 'desc' }, { submitted_at: 'asc' }],
        select: { score: true, passed: true },
      });
      return best
        ? { percent: best.score ?? 0, completed: true }
        : { percent: null, completed: false };
    }
    const progress = purchase
      ? await db.lessonProgress.findFirst({
          where: { purchase_id: purchase.id, lesson_id: lessonId },
          select: { completed: true },
        })
      : null;
    const done = !!progress?.completed;
    return { percent: done ? 100 : 0, completed: done };
  }

  /** Posts due scores. Returns how many were sent. */
  async drain(limit = 50): Promise<number> {
    const due = await this.prisma.ltiScoreOutbox.findMany({
      where: { status: 'pending', next_attempt_at: { lte: new Date() } },
      orderBy: { created_at: 'asc' },
      take: limit,
      include: {
        gradeLink: {
          include: { resourceLink: { include: { platform: true } } },
        },
      },
    });
    let sent = 0;
    for (const row of due) {
      const link = row.gradeLink.resourceLink;
      try {
        if (!link.lineitem_url)
          throw new Error('resource link has no line item');
        if (!link.platform.is_active) throw new Error('platform is not active');
        await this.client.postScore(
          link.platform,
          link.lineitem_url,
          row.payload as unknown as Parameters<
            LtiServicesClient['postScore']
          >[2],
        );
        await this.prisma.ltiScoreOutbox.update({
          where: { id: row.id },
          data: {
            status: 'sent',
            sent_at: new Date(),
            attempts: { increment: 1 },
            last_error: null,
          },
        });
        sent++;
      } catch (err) {
        const attempts = row.attempts + 1;
        const message = describe(err);
        this.logger.warn(
          `AGS score ${row.id} failed (try ${attempts}): ${message}`,
        );
        await this.prisma.ltiScoreOutbox.update({
          where: { id: row.id },
          data: {
            attempts,
            last_error: message,
            status: attempts >= MAX_ATTEMPTS ? 'failed' : 'pending',
            next_attempt_at: new Date(Date.now() + retryDelayMs(attempts)),
          },
        });
      }
    }
    return sent;
  }
}

function describe(err: unknown): string {
  const e = err as { response?: { status?: number }; message?: string };
  const status = e?.response?.status;
  return (
    (status ? `HTTP ${status}: ` : '') + String(e?.message ?? err).slice(0, 500)
  );
}
