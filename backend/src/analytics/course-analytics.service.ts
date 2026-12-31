import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { validTimeZone } from '../finance/earnings/earnings-report.service';

type Viewer = { id: string; role: string };

/** The step in a lesson list where the most learners stop, as a share of those who reached it. */
export function biggestDrop(steps: { lesson_id: string; completed: number }[]) {
  let worst: { lesson_id: string; lost: number; share: number } | null = null;
  for (let i = 1; i < steps.length; i++) {
    const before = steps[i - 1].completed;
    const lost = before - steps[i].completed;
    if (before > 0 && lost > 0) {
      const share = lost / before;
      if (!worst || share > worst.share)
        worst = { lesson_id: steps[i].lesson_id, lost, share };
    }
  }
  return worst
    ? { ...worst, share: Math.round(worst.share * 1000) / 10 }
    : null;
}

/**
 * One course as its instructor sees it (platform checklist part 29): enrolments by month,
 * completion, how far learners get lesson by lesson, quiz results and ratings. Refunded or
 * revoked enrolments are left out. Revenue over time is on the earnings page (part 28).
 */
@Injectable()
export class CourseAnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async forCourse(viewer: Viewer, courseId: string, tz?: string) {
    const zone = validTimeZone(tz);
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: {
        id: true,
        title: true,
        instructor: { select: { user_id: true } },
      },
    });
    if (!course) throw new NotFoundException('Course not found');
    if (course.instructor?.user_id !== viewer.id && viewer.role !== 'admin') {
      throw new ForbiddenException(
        'Only the course instructor can see its analytics',
      );
    }

    const since = new Date(Date.now() - 365 * 86_400_000);
    const active = { course_id: courseId, access_revoked_at: null };
    const [enrolled, completed, activeRecently, byMonth] = await Promise.all([
      this.prisma.coursePurchase.count({ where: active }),
      this.prisma.coursePurchase.count({
        where: { ...active, completed_at: { not: null } },
      }),
      this.prisma.lessonProgress
        .findMany({
          where: {
            purchase: active,
            updated_at: { gte: new Date(Date.now() - 30 * 86_400_000) },
          },
          distinct: ['purchase_id'],
          select: { purchase_id: true },
        })
        .then((r) => r.length),
      this.prisma.$queryRaw<
        { month: string; enrolled: bigint; completed: bigint }[]
      >`
        SELECT to_char(date_trunc('month', "created_at" AT TIME ZONE ${zone}), 'YYYY-MM') AS month,
               COUNT(*)::bigint AS enrolled,
               COUNT("completed_at")::bigint AS completed
          FROM "course_purchases"
         WHERE "course_id" = ${courseId}::uuid AND "access_revoked_at" IS NULL AND "created_at" >= ${since}
         GROUP BY 1 ORDER BY 1`,
    ]);

    // Lessons in the order learners meet them
    const lessons = await this.prisma.courseLesson.findMany({
      where: { course_id: courseId, is_published: true },
      select: {
        id: true,
        title: true,
        content_type: true,
        position: true,
        section: { select: { position: true } },
      },
    });
    lessons.sort(
      (a, b) =>
        (a.section?.position ?? 0) - (b.section?.position ?? 0) ||
        a.position - b.position,
    );
    const progress = await this.prisma.lessonProgress.groupBy({
      by: ['lesson_id', 'completed'],
      where: { lesson_id: { in: lessons.map((l) => l.id) }, purchase: active },
      _count: { _all: true },
    });
    const count = (id: string, done: boolean) =>
      progress.find((p) => p.lesson_id === id && p.completed === done)?._count
        ._all ?? 0;
    const funnel = lessons.map((l, i) => {
      const done = count(l.id, true);
      const started = done + count(l.id, false);
      return {
        position: i + 1,
        lesson_id: l.id,
        title: l.title,
        content_type: l.content_type,
        started,
        completed: done,
        completed_pct: enrolled ? Math.round((done / enrolled) * 1000) / 10 : 0,
      };
    });

    // Quizzes on these lessons
    const quizzes = await this.prisma.quiz.findMany({
      where: { lesson_id: { in: lessons.map((l) => l.id) } },
      select: { id: true, lesson_id: true, pass_score: true },
    });
    const quizStats = await Promise.all(
      quizzes.map(async (q) => {
        const [agg, learners, firstTry] = await Promise.all([
          this.prisma.quizAttempt.aggregate({
            where: { quiz_id: q.id, submitted_at: { not: null } },
            _count: { _all: true },
            _avg: { score: true },
          }),
          this.prisma.quizAttempt.groupBy({
            by: ['user_id'],
            where: { quiz_id: q.id, submitted_at: { not: null } },
            _max: { score: true },
          }),
          this.prisma.$queryRaw<{ passed: bigint; total: bigint }[]>`
            SELECT COUNT(*) FILTER (WHERE first."passed")::bigint AS passed, COUNT(*)::bigint AS total
              FROM (SELECT DISTINCT ON ("user_id") "passed"
                      FROM "quiz_attempts"
                     WHERE "quiz_id" = ${q.id}::uuid AND "submitted_at" IS NOT NULL
                     ORDER BY "user_id", "submitted_at") AS first`,
        ]);
        const passedLearners = learners.filter(
          (l) => (l._max.score ?? 0) >= q.pass_score,
        ).length;
        const ft = firstTry[0];
        return {
          quiz_id: q.id,
          lesson_id: q.lesson_id,
          lesson_title: lessons.find((l) => l.id === q.lesson_id)?.title ?? '',
          pass_score: q.pass_score,
          attempts: agg._count._all,
          learners: learners.length,
          average_score:
            agg._avg.score === null
              ? null
              : Math.round(agg._avg.score * 10) / 10,
          passed_pct: learners.length
            ? Math.round((passedLearners / learners.length) * 1000) / 10
            : null,
          first_try_pass_pct:
            ft && Number(ft.total) > 0
              ? Math.round((Number(ft.passed) / Number(ft.total)) * 1000) / 10
              : null,
        };
      }),
    );

    const ratings = await this.prisma.courseReview.groupBy({
      by: ['overall_rating'],
      where: { course_id: courseId, is_hidden: false },
      _count: { _all: true },
    });
    const ratingCount = ratings.reduce((s, r) => s + r._count._all, 0);
    const ratingAvg = ratingCount
      ? ratings.reduce((s, r) => s + r.overall_rating * r._count._all, 0) /
        ratingCount
      : null;

    return {
      course: { id: course.id, title: course.title },
      time_zone: zone,
      enrolled,
      completed,
      completion_pct: enrolled
        ? Math.round((completed / enrolled) * 1000) / 10
        : 0,
      active_last_30_days: activeRecently,
      months: byMonth.map((m) => ({
        month: m.month,
        enrolled: Number(m.enrolled),
        completed: Number(m.completed),
      })),
      lessons: funnel,
      biggest_drop: biggestDrop(funnel),
      quizzes: quizStats,
      ratings: {
        average: ratingAvg === null ? null : Math.round(ratingAvg * 10) / 10,
        count: ratingCount,
        by_stars: [5, 4, 3, 2, 1].map((stars) => ({
          stars,
          count:
            ratings.find((r) => Math.round(r.overall_rating) === stars)?._count
              ._all ?? 0,
        })),
      },
    };
  }
}
