import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../identity/audit.service';
import { LEARNING_TIME_ZONE, liveStreak } from '../gamification/learning-day';
import { LeaderboardSettings } from './leaderboard.settings';
import { Period, PERIODS, PeriodBounds, periodBounds } from './periods';
import {
  INSTRUCTOR_POINTS,
  InstructorScore,
  LearnerVisibility,
  PENALISED_SESSION_FLAGS,
  competitionRanks,
  effectiveVisibility,
  instructorDisplayName,
  instructorScore,
  isMinor,
  learnerDisplayName,
  percentileAtOrBelow,
  pointsToNextRank,
  rankAmong,
} from './scoring';

export interface Viewer {
  id: string;
  role: string;
}

/** Why a person is not on the public learner board. */
export type LearnerStatus =
  'ranked' | 'no_xp' | 'verify_email' | 'hidden' | 'excluded' | 'staff';

interface LearnerRow {
  user_id: string;
  score: number;
  last_at: Date;
  first_name: string | null;
  last_name: string | null;
  image: string | null;
  age_status: string;
  is_email_verified: boolean;
  role: string;
  visibility: string;
  excluded: boolean;
  level: number;
  total_xp: number;
  current_streak: number;
  last_active: Date | null;
}

interface RankedLearner extends LearnerRow {
  rank: number;
  shown_as: LearnerVisibility;
}

interface LearnerBoard {
  bounds: PeriodBounds;
  ranked: RankedLearner[];
  byUser: Map<string, LearnerRow>;
}

interface InstructorRow {
  instructor_id: string;
  user_id: string;
  first_name: string | null;
  last_name: string | null;
  image: string | null;
  profile_image: string | null;
  headline: string | null;
  kyc_status: string;
  is_active: boolean;
  visible: boolean;
  excluded: boolean;
  learner_points: number;
  raw_learner_points: number;
  learners: number;
  capped_learners: number;
  lessons: number;
  quizzes: number;
  courses: number;
  sessions: number;
  questions_answered: number;
  flagged_sessions: number;
  rating_sum: number;
  rating_count: number;
  published_courses: number;
}

type ScoredInstructor = InstructorRow & InstructorScore;

interface InstructorBoard {
  bounds: PeriodBounds;
  platformMean: number;
  ranked: (ScoredInstructor & { rank: number })[];
  byUser: Map<string, ScoredInstructor>;
}

/** Instructor standing: why someone with a profile is not on the public board. */
export type InstructorStatus =
  'ranked' | 'no_points' | 'not_approved' | 'hidden' | 'excluded';

const BOOKING_XP_STATUSES = ['confirmed', 'completed'];

@Injectable()
export class LeaderboardService {
  private readonly cache = new Map<
    string,
    { expires: number; value: unknown }
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: LeaderboardSettings,
    @Optional() private readonly audit?: AuditService,
  ) {}

  // ─── Cache ────────────────────────────────────────────────────────────────

  private async cached<T>(key: string, build: () => Promise<T>): Promise<T> {
    const ttl = this.settings.cacheMs;
    const hit = this.cache.get(key);
    if (ttl > 0 && hit && hit.expires > Date.now()) return hit.value as T;
    const value = await build();
    if (ttl > 0) this.cache.set(key, { expires: Date.now() + ttl, value });
    return value;
  }

  /** Called when a preference or an exclusion changes, so boards show it straight away. */
  clearCache() {
    this.cache.clear();
  }

  private window(column: string, b: PeriodBounds): Prisma.Sql {
    const col = Prisma.raw(column);
    // `to` is "now" in the app's clock; a second of slack keeps a row written in the same
    // millisecond (or with the database's finer clock) inside the period.
    const to = new Date(b.to.getTime() + 1000);
    return b.from
      ? Prisma.sql`${col} >= ${b.from} AND ${col} < ${to}`
      : Prisma.sql`${col} < ${to}`;
  }

  // ─── Learners ─────────────────────────────────────────────────────────────

  private learnerBoard(
    period: Period,
    courseId?: string,
    now = new Date(),
  ): Promise<LearnerBoard> {
    return this.cached(`learners:${period}:${courseId ?? 'global'}`, () =>
      this.buildLearnerBoard(period, courseId, now),
    );
  }

  private async buildLearnerBoard(
    period: Period,
    courseId: string | undefined,
    now: Date,
  ): Promise<LearnerBoard> {
    const bounds = periodBounds(period, now);
    const cap = this.settings.dailyXpCap;
    const courseFilter = courseId
      ? Prisma.sql`AND l.course_id = ${courseId}::uuid`
      : Prisma.empty;
    // A cap of 0 means no daily limit
    const dailyPoints =
      cap > 0
        ? Prisma.sql`LEAST(SUM(amount), ${cap}::int)`
        : Prisma.sql`SUM(amount)`;

    const rows = await this.prisma.$queryRaw<LearnerRow[]>`
      WITH logs AS (
        SELECT l.user_id, l.amount, l.created_at
        FROM xp_logs l
        LEFT JOIN course_purchases p
          ON l.course_id IS NOT NULL AND p.user_id = l.user_id AND p.course_id = l.course_id
        LEFT JOIN bookings b
          ON l.reason = 'session_booked' AND b.id::text = l.metadata->>'booking_id'
        WHERE ${this.window('l.created_at', bounds)}
          AND (l.course_id IS NULL OR (p.id IS NOT NULL AND p.access_revoked_at IS NULL))
          AND (l.reason <> 'session_booked' OR b.status IN (${Prisma.join(BOOKING_XP_STATUSES)}))
          ${courseFilter}
      ),
      daily AS (
        SELECT user_id,
               (created_at AT TIME ZONE ${LEARNING_TIME_ZONE})::date AS day,
               ${dailyPoints} AS pts,
               MAX(created_at) AS last_at
        FROM logs
        GROUP BY 1, 2
      ),
      totals AS (
        SELECT user_id, SUM(pts)::int AS score, MAX(last_at) AS last_at
        FROM daily
        GROUP BY user_id
      )
      SELECT t.user_id, t.score, t.last_at,
             u.first_name, u.last_name, u.image, u.age_status, u.is_email_verified, u.role,
             COALESCE(pr.learner_visibility, 'public') AS visibility,
             (pr.excluded_at IS NOT NULL) AS excluded,
             COALESCE(s.level, 1) AS level,
             COALESCE(s.total_xp, 0) AS total_xp,
             COALESCE(s.current_streak, 0) AS current_streak,
             s.last_active
      FROM totals t
      JOIN users u ON u.id = t.user_id
      LEFT JOIN leaderboard_preferences pr ON pr.user_id = t.user_id
      LEFT JOIN user_stats s ON s.user_id = t.user_id
      WHERE u.status = 'active' AND t.score > 0
      ORDER BY t.score DESC, t.last_at ASC, t.user_id ASC`;

    const byUser = new Map(rows.map((r) => [r.user_id, r]));
    const eligible = rows.filter((r) => this.learnerStatus(r) === 'ranked');
    const ranked = competitionRanks(eligible).map((r) => ({
      ...r,
      shown_as: effectiveVisibility(r.visibility, r.age_status),
    }));
    return { bounds, ranked, byUser };
  }

  private learnerStatus(r: LearnerRow | undefined): LearnerStatus {
    if (!r || r.score <= 0) return 'no_xp';
    if (r.role === 'admin') return 'staff';
    if (r.excluded) return 'excluded';
    if (this.settings.requireVerifiedEmail && !r.is_email_verified)
      return 'verify_email';
    if (effectiveVisibility(r.visibility, r.age_status) === 'hidden')
      return 'hidden';
    return 'ranked';
  }

  private publicLearner(r: RankedLearner, viewer?: Viewer | null) {
    const anonymous = r.shown_as !== 'public';
    return {
      rank: r.rank,
      name: anonymous ? null : learnerDisplayName(r.first_name, r.last_name),
      avatar: anonymous ? null : (r.image ?? null),
      anonymous,
      xp: r.score,
      level: r.level,
      current_streak: liveStreak(r.current_streak, r.last_active),
      is_me: !!viewer && viewer.id === r.user_id,
    };
  }

  /** Public learner board for a period, globally or for one course. */
  async learners(period: Period, viewer?: Viewer | null, courseId?: string) {
    let course: { id: string; title: string } | null = null;
    if (courseId) course = await this.assertCourseBoardAccess(courseId, viewer);
    const board = await this.learnerBoard(period, courseId);
    return {
      board: 'learners' as const,
      period,
      starts_at: board.bounds.from,
      resets_at: board.bounds.resets_at,
      course,
      daily_xp_cap: this.settings.dailyXpCap,
      total_ranked: board.ranked.length,
      entries: board.ranked
        .slice(0, this.settings.size)
        .map((r) => this.publicLearner(r, viewer)),
    };
  }

  /**
   * A course board shows who is enrolled in that course, so only its learners, its instructor
   * and admins may see it.
   */
  private async assertCourseBoardAccess(
    courseId: string,
    viewer?: Viewer | null,
  ) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: {
        id: true,
        title: true,
        instructor: { select: { user_id: true } },
      },
    });
    if (!course) throw new NotFoundException('Course not found');
    if (!viewer)
      throw new ForbiddenException(
        'Sign in to see the leaderboard for this course',
      );
    if (viewer.role === 'admin' || course.instructor.user_id === viewer.id)
      return { id: course.id, title: course.title };
    const purchase = await this.prisma.coursePurchase.findFirst({
      where: {
        user_id: viewer.id,
        course_id: courseId,
        access_revoked_at: null,
      },
      select: { id: true },
    });
    if (!purchase)
      throw new ForbiddenException(
        'Only learners in this course can see its leaderboard',
      );
    return { id: course.id, title: course.title };
  }

  private async learnerStanding(
    userId: string,
    period: Period,
    courseId?: string,
  ) {
    const board = await this.learnerBoard(period, courseId);
    const row = board.byUser.get(userId);
    const status = this.learnerStatus(row);
    const score = row?.score ?? 0;
    const ranked = board.ranked.find((r) => r.user_id === userId);
    // Hidden people still see where they would stand; others not on the board get no rank
    const rank =
      ranked?.rank ??
      (status === 'hidden' ? rankAmong(score, board.ranked) : null);
    return {
      period,
      starts_at: board.bounds.from,
      resets_at: board.bounds.resets_at,
      status,
      xp: score,
      rank,
      total_ranked: board.ranked.length,
      xp_to_next_rank:
        rank !== null && rank > 1
          ? pointsToNextRank(score, board.ranked)
          : null,
      percentile:
        rank !== null ? percentileAtOrBelow(score, board.ranked) : null,
    };
  }

  // ─── Instructors ──────────────────────────────────────────────────────────

  private instructorBoard(period: Period, now = new Date()) {
    return this.cached(`instructors:${period}`, () =>
      this.buildInstructorBoard(period, now),
    );
  }

  private async platformMeanRating(): Promise<number> {
    const [row] = await this.prisma.$queryRaw<{ mean: number | null }[]>`
      SELECT AVG(r)::float AS mean FROM (
        SELECT overall_rating AS r FROM course_reviews WHERE NOT is_hidden
        UNION ALL
        SELECT overall_rating FROM session_reviews
      ) x`;
    return row?.mean ?? INSTRUCTOR_POINTS.rating_default_mean;
  }

  private async buildInstructorBoard(
    period: Period,
    now: Date,
  ): Promise<InstructorBoard> {
    const bounds = periodBounds(period, now);
    const cap = this.settings.learnerCap;
    const verified = this.settings.requireVerifiedEmail;
    const P = INSTRUCTOR_POINTS;
    const flags = Prisma.join([...PENALISED_SESSION_FLAGS]);
    const learnerPoints =
      cap > 0 ? Prisma.sql`LEAST(SUM(pts), ${cap}::int)` : Prisma.sql`SUM(pts)`;

    const rows = await this.prisma.$queryRaw<InstructorRow[]>`
      WITH events AS (
        -- A learner finishes a lesson
        SELECT c.instructor_id, p.user_id AS learner_id, 'lesson' AS kind, ${P.lesson_completed}::int AS pts
        FROM lesson_progress lp
        JOIN course_purchases p ON p.id = lp.purchase_id
        JOIN courses c ON c.id = p.course_id
        WHERE lp.completed AND ${this.window('lp.completed_at', bounds)}
          AND p.access_revoked_at IS NULL
        UNION ALL
        -- A learner passes a quiz for the first time
        SELECT c.instructor_id, fp.user_id, 'quiz', ${P.quiz_first_pass}::int
        FROM (
          SELECT qa.user_id, qa.quiz_id, MIN(COALESCE(qa.submitted_at, qa.completed_at)) AS at
          FROM quiz_attempts qa
          WHERE qa.passed = true AND qa.status = 'submitted'
          GROUP BY 1, 2
        ) fp
        JOIN quizzes q ON q.id = fp.quiz_id
        JOIN course_lessons cl ON cl.id = q.lesson_id
        JOIN courses c ON c.id = cl.course_id
        JOIN course_purchases p
          ON p.user_id = fp.user_id AND p.course_id = c.id AND p.access_revoked_at IS NULL
        WHERE ${this.window('fp.at', bounds)}
        UNION ALL
        -- A learner completes a course
        SELECT c.instructor_id, p.user_id, 'course', ${P.course_completed}::int
        FROM course_purchases p
        JOIN courses c ON c.id = p.course_id
        WHERE ${this.window('p.completed_at', bounds)} AND p.access_revoked_at IS NULL
        UNION ALL
        -- A booked session delivered without a monitoring flag
        SELECT b.instructor_id, b.student_id, 'session', ${P.session_delivered}::int
        FROM bookings b
        JOIN availability_slots s ON s.id = b.slot_id
        WHERE b.status = 'completed'
          AND (b.session_flag IS NULL OR b.session_flag NOT IN (${flags}))
          AND ${this.window('s.starts_at', bounds)}
        UNION ALL
        -- A help session delivered without a monitoring flag
        SELECT h.helper_id, h.student_id, 'session', ${P.session_delivered}::int
        FROM help_sessions h
        WHERE h.status = 'completed'
          AND (h.session_flag IS NULL OR h.session_flag NOT IN (${flags}))
          AND ${this.window('h.completed_at', bounds)}
      ),
      counted AS (
        SELECT e.*
        FROM events e
        JOIN instructor_profiles ip ON ip.id = e.instructor_id
        JOIN users lu ON lu.id = e.learner_id
        WHERE e.learner_id <> ip.user_id
          AND lu.role <> 'admin'
          AND (${!verified} OR lu.is_email_verified)
      ),
      per_learner AS (
        SELECT instructor_id, learner_id,
               ${learnerPoints} AS pts,
               SUM(pts) AS raw,
               COUNT(*) FILTER (WHERE kind = 'lesson') AS lessons,
               COUNT(*) FILTER (WHERE kind = 'quiz') AS quizzes,
               COUNT(*) FILTER (WHERE kind = 'course') AS courses,
               COUNT(*) FILTER (WHERE kind = 'session') AS sessions
        FROM counted
        GROUP BY 1, 2
      ),
      learner_totals AS (
        SELECT instructor_id,
               SUM(pts)::int AS learner_points,
               SUM(raw)::int AS raw_learner_points,
               COUNT(*)::int AS learners,
               COUNT(*) FILTER (WHERE raw > pts)::int AS capped_learners,
               SUM(lessons)::int AS lessons,
               SUM(quizzes)::int AS quizzes,
               SUM(courses)::int AS courses,
               SUM(sessions)::int AS sessions
        FROM per_learner
        GROUP BY 1
      ),
      answers AS (
        SELECT c.instructor_id, COUNT(DISTINCT a.question_id)::int AS answered
        FROM lesson_answers a
        JOIN lesson_questions qn ON qn.id = a.question_id
        JOIN courses c ON c.id = qn.course_id
        JOIN instructor_profiles ip ON ip.id = c.instructor_id
        WHERE a.user_id = ip.user_id AND qn.user_id <> ip.user_id
          AND ${this.window('a.created_at', bounds)}
        GROUP BY 1
      ),
      flagged AS (
        SELECT instructor_id, COUNT(*)::int AS n FROM (
          SELECT b.instructor_id
          FROM bookings b
          JOIN availability_slots s ON s.id = b.slot_id
          WHERE b.session_flag IN (${flags}) AND ${this.window('s.starts_at', bounds)}
          UNION ALL
          SELECT h.helper_id
          FROM help_sessions h
          WHERE h.session_flag IN (${flags})
            AND ${this.window('COALESCE(h.session_started_at, h.created_at)', bounds)}
        ) f
        GROUP BY 1
      ),
      ratings AS (
        SELECT instructor_id, SUM(r)::int AS rating_sum, COUNT(*)::int AS rating_count FROM (
          SELECT c.instructor_id, cr.overall_rating AS r
          FROM course_reviews cr JOIN courses c ON c.id = cr.course_id
          WHERE NOT cr.is_hidden
          UNION ALL
          SELECT sr.instructor_id, sr.overall_rating FROM session_reviews sr
        ) x
        GROUP BY 1
      ),
      published AS (
        SELECT instructor_id, COUNT(*)::int AS n FROM courses WHERE status = 'published' GROUP BY 1
      )
      SELECT ip.id AS instructor_id, ip.user_id, u.first_name, u.last_name, u.image,
             ip.profile_image, ip.headline, ip.kyc_status, ip.is_active,
             COALESCE(pr.instructor_visible, true) AS visible,
             (pr.excluded_at IS NOT NULL) AS excluded,
             COALESCE(lt.learner_points, 0) AS learner_points,
             COALESCE(lt.raw_learner_points, 0) AS raw_learner_points,
             COALESCE(lt.learners, 0) AS learners,
             COALESCE(lt.capped_learners, 0) AS capped_learners,
             COALESCE(lt.lessons, 0) AS lessons,
             COALESCE(lt.quizzes, 0) AS quizzes,
             COALESCE(lt.courses, 0) AS courses,
             COALESCE(lt.sessions, 0) AS sessions,
             COALESCE(a.answered, 0) AS questions_answered,
             COALESCE(f.n, 0) AS flagged_sessions,
             COALESCE(r.rating_sum, 0) AS rating_sum,
             COALESCE(r.rating_count, 0) AS rating_count,
             COALESCE(pc.n, 0) AS published_courses
      FROM instructor_profiles ip
      JOIN users u ON u.id = ip.user_id
      LEFT JOIN leaderboard_preferences pr ON pr.user_id = ip.user_id
      LEFT JOIN learner_totals lt ON lt.instructor_id = ip.id
      LEFT JOIN answers a ON a.instructor_id = ip.id
      LEFT JOIN flagged f ON f.instructor_id = ip.id
      LEFT JOIN ratings r ON r.instructor_id = ip.id
      LEFT JOIN published pc ON pc.instructor_id = ip.id
      WHERE u.status = 'active'`;

    const platformMean = await this.platformMeanRating();
    const scored: ScoredInstructor[] = rows.map((r) => ({
      ...r,
      ...instructorScore(r, platformMean),
    }));
    const byUser = new Map(scored.map((s) => [s.user_id, s]));
    const eligible = scored
      .filter((s) => this.instructorStatus(s) === 'ranked')
      .sort(
        (a, b) =>
          b.score - a.score ||
          b.rating - a.rating ||
          b.learners - a.learners ||
          a.instructor_id.localeCompare(b.instructor_id),
      );
    return {
      bounds,
      platformMean,
      ranked: competitionRanks(eligible),
      byUser,
    };
  }

  private instructorStatus(s: ScoredInstructor | undefined): InstructorStatus {
    if (!s || s.kyc_status !== 'approved' || !s.is_active)
      return 'not_approved';
    if (s.excluded) return 'excluded';
    if (!s.visible) return 'hidden';
    if (s.score <= 0) return 'no_points';
    return 'ranked';
  }

  private reviewAverage(s: ScoredInstructor): number | null {
    return s.rating_count > 0
      ? Math.round((s.rating_sum / s.rating_count) * 10) / 10
      : null;
  }

  async instructors(period: Period, viewer?: Viewer | null) {
    const board = await this.instructorBoard(period);
    return {
      board: 'instructors' as const,
      period,
      starts_at: board.bounds.from,
      resets_at: board.bounds.resets_at,
      learner_cap: this.settings.learnerCap,
      total_ranked: board.ranked.length,
      entries: board.ranked.slice(0, this.settings.size).map((s) => ({
        rank: s.rank,
        instructor_id: s.instructor_id,
        name: instructorDisplayName(s.first_name, s.last_name),
        avatar: s.profile_image ?? s.image ?? null,
        headline: s.headline,
        score: s.score,
        average_rating: this.reviewAverage(s),
        review_count: s.rating_count,
        learners: s.learners,
        course_completions: s.courses,
        sessions_delivered: s.sessions,
        published_courses: s.published_courses,
        is_me: !!viewer && viewer.id === s.user_id,
      })),
    };
  }

  private async instructorStanding(userId: string, period: Period) {
    const board = await this.instructorBoard(period);
    const s = board.byUser.get(userId);
    if (!s) return null;
    const status = this.instructorStatus(s);
    const ranked = board.ranked.find((r) => r.user_id === userId);
    const rank =
      ranked?.rank ??
      (status === 'hidden' ? rankAmong(s.score, board.ranked) : null);
    return {
      period,
      starts_at: board.bounds.from,
      resets_at: board.bounds.resets_at,
      status,
      score: s.score,
      rank,
      total_ranked: board.ranked.length,
      points_to_next_rank:
        rank !== null && rank > 1
          ? pointsToNextRank(s.score, board.ranked)
          : null,
      breakdown: {
        lessons_completed: s.lessons,
        quiz_first_passes: s.quizzes,
        course_completions: s.courses,
        sessions_delivered: s.sessions,
        questions_answered: s.questions_answered,
        flagged_sessions: s.flagged_sessions,
        learners: s.learners,
        learners_at_cap: s.capped_learners,
        learner_points: s.base_points,
        learner_points_before_cap: s.raw_learner_points,
        answer_points: s.answer_points,
        penalty_points: s.penalty_points,
        rating: s.rating,
        average_rating: this.reviewAverage(s),
        review_count: s.rating_count,
        quality_factor: s.quality_factor,
      },
    };
  }

  // ─── My standing ──────────────────────────────────────────────────────────

  async me(viewer: Viewer, courseId?: string) {
    if (courseId) await this.assertCourseBoardAccess(courseId, viewer);
    const learner = await Promise.all(
      PERIODS.map((p) => this.learnerStanding(viewer.id, p, courseId)),
    );
    const profile = await this.prisma.instructorProfile.findUnique({
      where: { user_id: viewer.id },
      select: { id: true },
    });
    const instructor = profile
      ? (
          await Promise.all(
            PERIODS.map((p) => this.instructorStanding(viewer.id, p)),
          )
        ).filter((x) => x !== null)
      : [];
    return {
      course_id: courseId ?? null,
      learner,
      instructor: profile ? instructor : null,
      courses: await this.boardCourses(viewer),
      points: INSTRUCTOR_POINTS,
      daily_xp_cap: this.settings.dailyXpCap,
      learner_cap: this.settings.learnerCap,
    };
  }

  /** Courses the viewer can open a board for: their own enrolments and the courses they teach. */
  private async boardCourses(viewer: Viewer) {
    const [purchases, taught] = await Promise.all([
      this.prisma.coursePurchase.findMany({
        where: { user_id: viewer.id, access_revoked_at: null },
        select: { course: { select: { id: true, title: true } } },
        orderBy: { created_at: 'desc' },
        take: 50,
      }),
      this.prisma.course.findMany({
        where: {
          instructor: { user_id: viewer.id },
          status: { in: ['published', 'archived'] },
        },
        select: { id: true, title: true },
        orderBy: { created_at: 'desc' },
        take: 50,
      }),
    ]);
    const seen = new Set<string>();
    const out: { id: string; title: string; role: 'learner' | 'instructor' }[] =
      [];
    for (const c of taught) {
      seen.add(c.id);
      out.push({ id: c.id, title: c.title, role: 'instructor' });
    }
    for (const p of purchases) {
      if (seen.has(p.course.id)) continue;
      seen.add(p.course.id);
      out.push({ id: p.course.id, title: p.course.title, role: 'learner' });
    }
    return out;
  }

  // ─── Preferences ──────────────────────────────────────────────────────────

  async getPreferences(userId: string) {
    const [pref, user, profile] = await Promise.all([
      this.prisma.leaderboardPreference.findUnique({
        where: { user_id: userId },
      }),
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { age_status: true },
      }),
      this.prisma.instructorProfile.findUnique({
        where: { user_id: userId },
        select: { id: true },
      }),
    ]);
    const chosen = (pref?.learner_visibility ?? 'public') as LearnerVisibility;
    return {
      learner_visibility: chosen,
      effective_learner_visibility: effectiveVisibility(
        chosen,
        user?.age_status,
      ),
      minor_limited: isMinor(user?.age_status),
      instructor_visible: pref?.instructor_visible ?? true,
      is_instructor: !!profile,
      excluded: !!pref?.excluded_at,
      excluded_reason: pref?.excluded_reason ?? null,
    };
  }

  async updatePreferences(
    userId: string,
    input: {
      learner_visibility?: LearnerVisibility;
      instructor_visible?: boolean;
    },
  ) {
    const data: Prisma.LeaderboardPreferenceUncheckedUpdateInput = {};
    if (input.learner_visibility !== undefined)
      data.learner_visibility = input.learner_visibility;
    if (input.instructor_visible !== undefined)
      data.instructor_visible = input.instructor_visible;
    await this.prisma.leaderboardPreference.upsert({
      where: { user_id: userId },
      create: {
        user_id: userId,
        learner_visibility: input.learner_visibility ?? 'public',
        instructor_visible: input.instructor_visible ?? true,
      },
      update: data,
    });
    this.clearCache();
    return this.getPreferences(userId);
  }

  // ─── Admin ────────────────────────────────────────────────────────────────

  async exclude(admin: Viewer, userId: string, reason: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!user) throw new NotFoundException('User not found');
    const now = new Date();
    await this.prisma.leaderboardPreference.upsert({
      where: { user_id: userId },
      create: {
        user_id: userId,
        excluded_at: now,
        excluded_reason: reason,
        excluded_by: admin.id,
      },
      update: {
        excluded_at: now,
        excluded_reason: reason,
        excluded_by: admin.id,
      },
    });
    this.clearCache();
    await this.audit?.record({
      action: 'leaderboard.exclusion.added',
      actor: admin,
      targetType: 'user',
      targetId: userId,
      metadata: { reason },
    });
    return { user_id: userId, excluded: true, reason };
  }

  async lift(admin: Viewer, userId: string) {
    await this.prisma.leaderboardPreference.updateMany({
      where: { user_id: userId },
      data: { excluded_at: null, excluded_reason: null, excluded_by: null },
    });
    this.clearCache();
    await this.audit?.record({
      action: 'leaderboard.exclusion.lifted',
      actor: admin,
      targetType: 'user',
      targetId: userId,
    });
    return { user_id: userId, excluded: false };
  }

  // ─── Older apps ───────────────────────────────────────────────────────────

  /**
   * The shape GET /api/gamification/leaderboard has always returned (all time), for app versions
   * that predate the new boards. The new privacy and eligibility rules apply.
   */
  async legacyAllTime() {
    const board = await this.learnerBoard('all');
    return board.ranked.slice(0, this.settings.size).map((r) => {
      const anonymous = r.shown_as !== 'public';
      return {
        rank: r.rank,
        name: anonymous
          ? 'Anonymous learner'
          : learnerDisplayName(r.first_name, r.last_name),
        avatar: anonymous ? null : (r.image ?? null),
        total_xp: r.total_xp,
        level: r.level,
        current_streak: liveStreak(r.current_streak, r.last_active),
      };
    });
  }
}
