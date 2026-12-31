import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { alsoTaken } from './recommend';

/**
 * What to do next, for the learner's dashboard: reviews that are due, the skills they find
 * hardest, and courses that learners with the same courses went on to take. Worked out from the
 * learner's own records and course totals; nothing is shared with anyone.
 */
@Injectable()
export class RecommendationsService {
  constructor(private readonly prisma: PrismaService) {}

  async forUser(userId: string, now = new Date()) {
    const [due, weak, mine] = await Promise.all([
      this.prisma.skillMastery.count({
        where: { user_id: userId, next_review_at: { lte: now } },
      }),
      this.prisma.skillMastery.findMany({
        where: { user_id: userId, mastered_at: null, attempts: { gte: 3 } },
        orderBy: { p_known: 'asc' },
        take: 3,
        select: { skill_id: true, p_known: true },
      }),
      this.prisma.coursePurchase.findMany({
        where: { user_id: userId },
        select: { course_id: true, course: { select: { category_id: true } } },
      }),
    ]);
    const skills = weak.length
      ? await this.prisma.skill.findMany({
          where: { id: { in: weak.map((w) => w.skill_id) } },
          select: { id: true, name: true },
        })
      : [];
    const skillName = new Map(skills.map((s) => [s.id, s.name]));
    const mineIds = mine.map((m) => m.course_id);

    let picks: { course_id: string; reason: 'also_taken' | 'popular' }[] = [];
    if (mineIds.length) {
      // Other learners of my courses, at most 500, and what else they took.
      const peers = await this.prisma.coursePurchase.findMany({
        where: {
          course_id: { in: mineIds },
          user_id: { not: userId },
          access_revoked_at: null,
        },
        select: { user_id: true },
        distinct: ['user_id'],
        take: 500,
      });
      if (peers.length) {
        const theirs = await this.prisma.coursePurchase.findMany({
          where: {
            user_id: { in: peers.map((p) => p.user_id) },
            access_revoked_at: null,
          },
          select: { user_id: true, course_id: true },
        });
        const byUser = new Map<string, string[]>();
        for (const t of theirs) {
          byUser.set(t.user_id, [
            ...(byUser.get(t.user_id) ?? []),
            t.course_id,
          ]);
        }
        const pairs: { course_id: string; others: string[] }[] = [];
        for (const list of byUser.values()) {
          for (const c of list) pairs.push({ course_id: c, others: list });
        }
        picks = alsoTaken(mineIds, pairs, 12).map((p) => ({
          course_id: p.course_id,
          reason: 'also_taken' as const,
        }));
      }
    }
    if (picks.length < 6) {
      const categories = [
        ...new Set(mine.map((m) => m.course.category_id).filter(Boolean)),
      ] as string[];
      const popular = await this.prisma.coursePurchase.groupBy({
        by: ['course_id'],
        where: {
          course_id: { notIn: [...mineIds, ...picks.map((p) => p.course_id)] },
          course: {
            status: 'published',
            ...(categories.length ? { category_id: { in: categories } } : {}),
          },
        },
        _count: { _all: true },
        orderBy: { _count: { course_id: 'desc' } },
        take: 12,
      });
      picks.push(
        ...popular.map((p) => ({
          course_id: p.course_id,
          reason: 'popular' as const,
        })),
      );
    }
    const courses = await this.prisma.course.findMany({
      where: {
        id: { in: picks.map((p) => p.course_id) },
        status: 'published',
      },
      select: { id: true, title: true, slug: true, thumbnail: true },
    });
    const byId = new Map(courses.map((c) => [c.id, c]));
    return {
      review_due: due,
      weak_skills: weak.map((w) => ({
        id: w.skill_id,
        name: skillName.get(w.skill_id) ?? null,
        p_known: Math.round(w.p_known * 100) / 100,
      })),
      courses: picks
        .filter((p) => byId.has(p.course_id))
        .slice(0, 6)
        .map((p) => ({ ...byId.get(p.course_id)!, reason: p.reason })),
    };
  }
}
