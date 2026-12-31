import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { isMinor } from '../leaderboard/scoring';
import {
  AUDIENCES,
  METRICS,
  evaluate,
  parseVariants,
  participates,
  twoProportionP,
  type Metric,
} from './flags';

export interface FlagInput {
  description: string;
  enabled: boolean;
  rollout_pct: number;
  audience: string;
  variants?: unknown;
  primary_metric?: string | null;
}

const WINDOW_DAYS = 14;
const MIN_PER_VARIANT = 100;

/** Feature flags and A/B experiments (phase H). */
@Injectable()
export class FlagsService {
  constructor(private readonly prisma: PrismaService) {}

  list() {
    return this.prisma.featureFlag.findMany({ orderBy: { key: 'asc' } });
  }

  async save(key: string, dto: FlagInput, adminId: string, now = new Date()) {
    if (!/^[a-z][a-z0-9_.-]{1,59}$/.test(key)) {
      throw new BadRequestException(
        'A key is lower-case letters, digits, dots, dashes and underscores.',
      );
    }
    if (!(AUDIENCES as readonly string[]).includes(dto.audience)) {
      throw new BadRequestException('Unknown audience.');
    }
    const variants =
      dto.variants === undefined || dto.variants === null
        ? null
        : parseVariants(dto.variants);
    if (dto.variants && !variants) {
      throw new BadRequestException(
        'Variants are two or more { key, weight }, the first one called control.',
      );
    }
    if (
      variants &&
      (!dto.primary_metric ||
        !(METRICS as readonly string[]).includes(dto.primary_metric))
    ) {
      throw new BadRequestException('An experiment needs a primary metric.');
    }
    const before = await this.prisma.featureFlag.findUnique({ where: { key } });
    if (before && parseVariants(before.variants) && before.started_at) {
      const changed =
        JSON.stringify(before.variants) !== JSON.stringify(variants);
      if (changed) {
        throw new BadRequestException(
          'The versions of a started experiment cannot change. Make a new experiment instead.',
        );
      }
    }
    const data = {
      description: dto.description.trim(),
      enabled: dto.enabled,
      rollout_pct: Math.max(0, Math.min(100, Math.round(dto.rollout_pct))),
      audience: dto.audience,
      variants: variants
        ? (variants as unknown as Prisma.InputJsonValue)
        : Prisma.DbNull,
      primary_metric: variants ? dto.primary_metric : null,
      updated_by: adminId,
      ...(variants && dto.enabled && !before?.started_at
        ? { started_at: now }
        : {}),
    };
    return this.prisma.featureFlag.upsert({
      where: { key },
      create: { key, ...data },
      update: data,
    });
  }

  async remove(key: string) {
    await this.prisma.featureFlag.deleteMany({ where: { key } });
    return { removed: true };
  }

  /** Plain features that are on for everyone, for pages shown before sign-in. */
  async publicFlags(): Promise<Record<string, boolean>> {
    const rows = await this.prisma.featureFlag.findMany({
      where: { enabled: true, audience: 'all', rollout_pct: 100 },
    });
    const out: Record<string, boolean> = {};
    for (const r of rows) if (!parseVariants(r.variants)) out[r.key] = true;
    return out;
  }

  /** Every flag for this person. Seeing a running experiment records which version they got. */
  async forUser(userId: string): Promise<Record<string, boolean | string>> {
    const [user, rows] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { role: true, age_status: true },
      }),
      this.prisma.featureFlag.findMany(),
    ]);
    if (!user) return {};
    const person = {
      id: userId,
      role: user.role,
      minor: isMinor(user.age_status),
    };
    const out: Record<string, boolean | string> = {};
    const exposures: { flag_key: string; user_id: string; variant: string }[] =
      [];
    for (const r of rows) {
      const value = evaluate(r, person);
      out[r.key] = value;
      if (typeof value === 'string' && participates(r, person)) {
        exposures.push({ flag_key: r.key, user_id: userId, variant: value });
      }
    }
    if (exposures.length) {
      await this.prisma.experimentExposure.createMany({
        data: exposures,
        skipDuplicates: true,
      });
    }
    return out;
  }

  private metricSql(metric: Metric): Prisma.Sql {
    const win = Prisma.sql`BETWEEN e.first_at AND e.first_at + make_interval(days => ${WINDOW_DAYS})`;
    switch (metric) {
      case 'lesson_completed':
        return Prisma.sql`EXISTS (SELECT 1 FROM lesson_progress lp JOIN course_purchases cp ON cp.id = lp.purchase_id
          WHERE cp.user_id = e.user_id AND lp.completed_at ${win})`;
      case 'course_enrolled':
        return Prisma.sql`EXISTS (SELECT 1 FROM course_purchases cp WHERE cp.user_id = e.user_id AND cp.created_at ${win})`;
      case 'practice_answered':
        return Prisma.sql`EXISTS (SELECT 1 FROM practice_answers pa JOIN practice_sessions ps ON ps.id = pa.session_id
          WHERE ps.user_id = e.user_id AND pa.answered_at ${win})`;
      case 'mock_exam_finished':
        return Prisma.sql`EXISTS (SELECT 1 FROM exam_attempts ea WHERE ea.user_id = e.user_id AND ea.status = 'submitted' AND ea.submitted_at ${win})`;
    }
  }

  /**
   * Results per version: people counted, and the share who did each thing within 14 days of
   * first seeing the experiment, compared with control.
   */
  async results(key: string) {
    const flag = await this.prisma.featureFlag.findUnique({ where: { key } });
    const variants = flag ? parseVariants(flag.variants) : null;
    if (!flag || !variants) throw new NotFoundException('Experiment not found');
    const metrics = {} as Record<
      Metric,
      { variant: string; n: number; x: number }[]
    >;
    for (const m of METRICS) {
      const rows = await this.prisma.$queryRaw<
        { variant: string; n: bigint; x: bigint }[]
      >(Prisma.sql`SELECT e.variant, COUNT(*)::bigint AS n,
          COUNT(*) FILTER (WHERE ${this.metricSql(m)})::bigint AS x
        FROM experiment_exposures e WHERE e.flag_key = ${key} GROUP BY e.variant`);
      metrics[m] = rows.map((r) => ({
        variant: r.variant,
        n: Number(r.n),
        x: Number(r.x),
      }));
    }
    const versions = variants.map((v) => {
      const per = {} as Record<
        Metric,
        { rate: number | null; x: number; p_value: number | null }
      >;
      for (const m of METRICS) {
        const mine = metrics[m].find((r) => r.variant === v.key) ?? {
          n: 0,
          x: 0,
        };
        const control = metrics[m].find((r) => r.variant === 'control') ?? {
          n: 0,
          x: 0,
        };
        per[m] = {
          x: mine.x,
          rate: mine.n ? Math.round((mine.x / mine.n) * 1000) / 10 : null,
          p_value:
            v.key === 'control'
              ? null
              : twoProportionP(control, mine) === null
                ? null
                : Math.round(twoProportionP(control, mine)! * 1000) / 1000,
        };
      }
      const n =
        metrics.lesson_completed.find((r) => r.variant === v.key)?.n ?? 0;
      return { key: v.key, weight: v.weight, people: n, metrics: per };
    });
    return {
      key,
      primary_metric: flag.primary_metric,
      started_at: flag.started_at,
      window_days: WINDOW_DAYS,
      enough_data: versions.every((v) => v.people >= MIN_PER_VARIANT),
      min_per_version: MIN_PER_VARIANT,
      versions,
    };
  }
}
