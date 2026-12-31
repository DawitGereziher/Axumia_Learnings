import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { addisDay, addisDayRange } from './flags';

export const DAILY_METRICS = [
  'new_users',
  'active_learners',
  'enrolments',
  'lessons_completed',
  'practice_answers',
  'mock_exams_finished',
  'tutor_questions',
] as const;
export type DailyMetric = (typeof DAILY_METRICS)[number];

/**
 * Platform totals per day, worked out from the records the platform already keeps. Nothing new
 * is tracked about anyone, and only counts are stored.
 */
@Injectable()
export class MetricsService {
  constructor(private readonly prisma: PrismaService) {}

  private async count(sql: Prisma.Sql): Promise<number> {
    const rows = await this.prisma.$queryRaw<{ n: bigint }[]>(sql);
    return Number(rows[0]?.n ?? 0);
  }

  async computeDay(day: string): Promise<Record<DailyMetric, number>> {
    const { from, to } = addisDayRange(day);
    const values: Record<DailyMetric, number> = {
      new_users: await this.count(
        Prisma.sql`SELECT COUNT(*)::bigint AS n FROM users WHERE created_at >= ${from} AND created_at < ${to}`,
      ),
      active_learners: await this
        .count(Prisma.sql`SELECT COUNT(DISTINCT u)::bigint AS n FROM (
          SELECT cp.user_id AS u FROM lesson_progress lp JOIN course_purchases cp ON cp.id = lp.purchase_id
            WHERE lp.updated_at >= ${from} AND lp.updated_at < ${to}
          UNION SELECT ps.user_id FROM practice_answers pa JOIN practice_sessions ps ON ps.id = pa.session_id
            WHERE pa.answered_at >= ${from} AND pa.answered_at < ${to}
          UNION SELECT user_id FROM exam_attempts WHERE started_at >= ${from} AND started_at < ${to}
        ) a`),
      enrolments: await this.count(
        Prisma.sql`SELECT COUNT(*)::bigint AS n FROM course_purchases WHERE created_at >= ${from} AND created_at < ${to}`,
      ),
      lessons_completed: await this.count(
        Prisma.sql`SELECT COUNT(*)::bigint AS n FROM lesson_progress WHERE completed_at >= ${from} AND completed_at < ${to}`,
      ),
      practice_answers: await this.count(
        Prisma.sql`SELECT COUNT(*)::bigint AS n FROM practice_answers WHERE answered_at >= ${from} AND answered_at < ${to}`,
      ),
      mock_exams_finished: await this.count(
        Prisma.sql`SELECT COUNT(*)::bigint AS n FROM exam_attempts WHERE status = 'submitted' AND submitted_at >= ${from} AND submitted_at < ${to}`,
      ),
      tutor_questions: await this.count(
        Prisma.sql`SELECT COUNT(*)::bigint AS n FROM tutor_messages WHERE role = 'user' AND created_at >= ${from} AND created_at < ${to}`,
      ),
    };
    const date = new Date(`${day}T00:00:00Z`);
    await this.prisma.$transaction(
      DAILY_METRICS.map((metric) =>
        this.prisma.metricDaily.upsert({
          where: { day_metric: { day: date, metric } },
          create: { day: date, metric, value: values[metric] },
          update: { value: values[metric] },
        }),
      ),
    );
    return values;
  }

  /** Yesterday and the day before (late offline answers arrive the next day). */
  async computeRecent(now = new Date(), days = 2) {
    const out: string[] = [];
    for (let i = 1; i <= days; i++) {
      const day = addisDay(new Date(now.getTime() - i * 86_400_000));
      await this.computeDay(day);
      out.push(day);
    }
    return { days: out };
  }

  async series(days: number, now = new Date()) {
    const n = Math.max(1, Math.min(180, Math.round(days)));
    const since = new Date(
      `${addisDay(new Date(now.getTime() - n * 86_400_000))}T00:00:00Z`,
    );
    const rows = await this.prisma.metricDaily.findMany({
      where: { day: { gte: since } },
      orderBy: { day: 'asc' },
    });
    const byDay = new Map<string, Record<string, number>>();
    for (const r of rows) {
      const d = r.day.toISOString().slice(0, 10);
      const entry = byDay.get(d) ?? {};
      entry[r.metric] = r.value;
      byDay.set(d, entry);
    }
    return {
      metrics: DAILY_METRICS,
      days: [...byDay.entries()].map(([day, values]) => ({ day, values })),
    };
  }
}
