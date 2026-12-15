import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  CurriculumSnapshot,
  parseSnapshot,
  requiredLessonIds,
  snapshotHash,
} from './curriculum';

type Db = PrismaService | Prisma.TransactionClient;

export interface LearnerRequirements {
  /** Lessons the learner must finish, in no particular order. */
  required: string[];
  /** Published lessons that are not required (added after the learner's version). */
  newLessons: string[];
  pinnedVersion: number | null;
  latestVersion: number | null;
}

/**
 * Course versions (phase 4, L-06). Publishing a changed curriculum records a new snapshot;
 * each purchase is pinned to the version it was bought on (a database trigger sets it).
 */
@Injectable()
export class CourseVersionsService {
  constructor(private readonly prisma: PrismaService) {}

  async buildSnapshot(
    courseId: string,
    db: Db = this.prisma,
  ): Promise<CurriculumSnapshot> {
    const [sections, lessons] = await Promise.all([
      db.courseSection.findMany({
        where: { course_id: courseId },
        select: { id: true, title: true, position: true },
      }),
      db.courseLesson.findMany({
        where: { course_id: courseId, is_published: true },
        select: {
          id: true,
          title: true,
          section_id: true,
          position: true,
          content_type: true,
          requires_progress: true,
          duration_s: true,
          quiz: { select: { id: true, is_gating: true } },
        },
      }),
    ]);
    return {
      sections,
      lessons: lessons.map((l) => ({
        id: l.id,
        title: l.title,
        section_id: l.section_id,
        position: l.position,
        content_type: l.content_type,
        requires_progress: l.requires_progress,
        duration_s: l.duration_s,
        quiz_id: l.quiz?.id ?? null,
        is_gating: l.quiz?.is_gating ?? false,
      })),
    };
  }

  /**
   * Records the curriculum as published. A new version is created only when it differs from
   * the latest one. Returns the course's current version number.
   */
  async recordPublished(
    courseId: string,
    publishedBy: string | null,
  ): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`course-version:${courseId}`}))`;
      const snapshot = await this.buildSnapshot(courseId, tx);
      const hash = snapshotHash(snapshot);
      const latest = await tx.courseVersion.findFirst({
        where: { course_id: courseId },
        orderBy: { version: 'desc' },
      });
      const latestSnapshot = latest ? parseSnapshot(latest.snapshot) : null;
      if (latest && latestSnapshot && snapshotHash(latestSnapshot) === hash) {
        await tx.course.update({
          where: { id: courseId },
          data: { version: latest.version },
        });
        return latest.version;
      }
      const version = (latest?.version ?? 0) + 1;
      await tx.courseVersion.create({
        data: {
          course_id: courseId,
          version,
          snapshot: snapshot as unknown as Prisma.InputJsonValue,
          content_hash: hash,
          published_by: publishedBy,
        },
      });
      await tx.course.update({ where: { id: courseId }, data: { version } });
      return version;
    });
  }

  async snapshotFor(
    courseId: string,
    version: number | null,
    db: Db = this.prisma,
  ) {
    if (!version) return null;
    const row = await db.courseVersion.findUnique({
      where: { course_id_version: { course_id: courseId, version } },
      select: { snapshot: true },
    });
    return row ? parseSnapshot(row.snapshot) : null;
  }

  async requirementsFor(
    purchase: { course_id: string; course_version: number | null },
    db: Db = this.prisma,
  ): Promise<LearnerRequirements> {
    const [published, pinned, latest] = await Promise.all([
      db.courseLesson.findMany({
        where: { course_id: purchase.course_id, is_published: true },
        select: { id: true },
      }),
      this.snapshotFor(purchase.course_id, purchase.course_version, db),
      db.courseVersion.findFirst({
        where: { course_id: purchase.course_id },
        orderBy: { version: 'desc' },
        select: { version: true },
      }),
    ]);
    const publishedIds = published.map((l) => l.id);
    const required = requiredLessonIds(pinned, publishedIds);
    const requiredSet = new Set(required);
    return {
      required,
      newLessons: publishedIds.filter((id) => !requiredSet.has(id)),
      pinnedVersion: pinned ? purchase.course_version : null,
      latestVersion: latest?.version ?? null,
    };
  }

  /** Moves the learner's requirements to the latest version. Completed lessons keep counting. */
  async upgrade(userId: string, courseId: string) {
    const purchase = await this.prisma.coursePurchase.findUnique({
      where: { user_id_course_id: { user_id: userId, course_id: courseId } },
      select: { id: true, access_revoked_at: true, course_version: true },
    });
    if (!purchase)
      throw new NotFoundException('You are not enrolled in this course');
    if (purchase.access_revoked_at) {
      throw new ForbiddenException('Access to this course has ended');
    }
    const latest = await this.prisma.courseVersion.findFirst({
      where: { course_id: courseId },
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    if (!latest || latest.version === purchase.course_version) {
      return { version: purchase.course_version, changed: false };
    }
    await this.prisma.coursePurchase.update({
      where: { id: purchase.id },
      data: { course_version: latest.version },
    });
    return { version: latest.version, changed: true };
  }
}
