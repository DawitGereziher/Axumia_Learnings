import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export interface SkillNode {
  id: string;
  slug: string;
  name: string;
  name_am: string | null;
  description: string | null;
  parent_id: string | null;
  framework: string;
  subject: string | null;
  grade: number | null;
  position: number;
  is_active: boolean;
}

export interface SkillImportRow {
  slug: string;
  name: string;
  name_am?: string | null;
  description?: string | null;
  parent_slug?: string | null;
  framework?: string;
  subject?: string | null;
  grade?: number | null;
  position?: number;
}

const SLUG = /^[a-z0-9]+(?:[-.][a-z0-9]+)*$/;
const CACHE_MS = 60_000;

/** The skills map and who may tag what with it (phase A). */
@Injectable()
export class SkillsService {
  private cache: { at: number; rows: SkillNode[] } | null = null;

  constructor(private readonly prisma: PrismaService) {}

  /** Every skill, read once a minute at most: the map is small and changes rarely. */
  async all(): Promise<SkillNode[]> {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) {
      return this.cache.rows;
    }
    const rows = await this.prisma.skill.findMany({
      orderBy: [{ position: 'asc' }, { name: 'asc' }],
      select: {
        id: true,
        slug: true,
        name: true,
        name_am: true,
        description: true,
        parent_id: true,
        framework: true,
        subject: true,
        grade: true,
        position: true,
        is_active: true,
      },
    });
    this.cache = { at: Date.now(), rows };
    return rows;
  }

  clearCache() {
    this.cache = null;
  }

  async list(filter: {
    framework?: string;
    subject?: string;
    grade?: number;
    q?: string;
  }) {
    const q = filter.q?.trim().toLowerCase();
    const rows = (await this.all()).filter(
      (s) =>
        s.is_active &&
        (!filter.framework || s.framework === filter.framework) &&
        (!filter.subject || s.subject === filter.subject) &&
        (!filter.grade || s.grade === filter.grade) &&
        (!q ||
          s.name.toLowerCase().includes(q) ||
          (s.name_am ?? '').includes(q) ||
          s.slug.includes(q)),
    );
    const subjects = [
      ...new Set(
        (await this.all())
          .filter((s) => s.is_active && s.subject)
          .map((s) => s.subject!),
      ),
    ].sort();
    return { skills: rows, subjects };
  }

  async get(id: string) {
    const all = await this.all();
    const skill = all.find((s) => s.id === id && s.is_active);
    if (!skill) throw new NotFoundException('Skill not found');
    const byId = new Map(all.map((s) => [s.id, s]));
    const ancestors: SkillNode[] = [];
    let p = skill.parent_id ? byId.get(skill.parent_id) : undefined;
    while (p && ancestors.length < 20) {
      ancestors.unshift(p);
      p = p.parent_id ? byId.get(p.parent_id) : undefined;
    }
    const children = all.filter((s) => s.parent_id === id && s.is_active);
    const [lessons, questions] = await Promise.all([
      this.prisma.lessonSkill.count({
        where: {
          skill_id: { in: this.descendantIds(all, id) },
          lesson: { is_published: true, course: { status: 'published' } },
        },
      }),
      this.prisma.bankQuestion.count({
        where: {
          skill_id: { in: this.descendantIds(all, id) },
          status: 'published',
          bank: { status: 'published', purpose: 'practice' },
        },
      }),
    ]);
    return {
      ...skill,
      ancestors,
      children,
      counts: { lessons, practice_questions: questions },
    };
  }

  /** The skill and everything under it. */
  descendantIds(all: SkillNode[], rootId: string): string[] {
    const kids = new Map<string, string[]>();
    for (const s of all) {
      if (!s.parent_id) continue;
      const list = kids.get(s.parent_id) ?? [];
      list.push(s.id);
      kids.set(s.parent_id, list);
    }
    const out: string[] = [];
    const stack = [rootId];
    const seen = new Set<string>();
    while (stack.length) {
      const id = stack.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(id);
      stack.push(...(kids.get(id) ?? []));
    }
    return out;
  }

  /** Skills with no active children: the ones mastery is tracked on. */
  leafIds(all: SkillNode[], ids: string[]): string[] {
    const hasChild = new Set(
      all.filter((s) => s.is_active && s.parent_id).map((s) => s.parent_id!),
    );
    const active = new Set(all.filter((s) => s.is_active).map((s) => s.id));
    return ids.filter((id) => active.has(id) && !hasChild.has(id));
  }

  // ── Admin: edit the map ────────────────────────────────────────────────────

  private checkSlug(slug: string) {
    if (!SLUG.test(slug) || slug.length > 120) {
      throw new BadRequestException(
        'A skill slug uses lowercase letters, digits, dots and dashes',
      );
    }
  }

  private async assertParent(
    parentId: string | null | undefined,
    selfId?: string,
  ) {
    if (!parentId) return;
    const all = await this.all();
    if (!all.some((s) => s.id === parentId)) {
      throw new BadRequestException('Parent skill not found');
    }
    if (selfId && this.descendantIds(all, selfId).includes(parentId)) {
      throw new BadRequestException('A skill cannot sit under itself');
    }
  }

  async create(dto: SkillImportRow & { parent_id?: string | null }) {
    this.checkSlug(dto.slug);
    await this.assertParent(dto.parent_id);
    try {
      const row = await this.prisma.skill.create({
        data: {
          slug: dto.slug,
          name: dto.name,
          name_am: dto.name_am ?? null,
          description: dto.description ?? null,
          parent_id: dto.parent_id ?? null,
          framework: dto.framework ?? 'curriculum',
          subject: dto.subject ?? null,
          grade: dto.grade ?? null,
          position: dto.position ?? 0,
        },
      });
      this.clearCache();
      return row;
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') {
        throw new ConflictException('A skill with this slug already exists');
      }
      throw err;
    }
  }

  async update(
    id: string,
    dto: Partial<SkillImportRow> & {
      parent_id?: string | null;
      is_active?: boolean;
    },
  ) {
    const existing = await this.prisma.skill.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Skill not found');
    if (dto.slug !== undefined) this.checkSlug(dto.slug);
    if (dto.parent_id !== undefined) await this.assertParent(dto.parent_id, id);
    const row = await this.prisma.skill.update({
      where: { id },
      data: {
        slug: dto.slug,
        name: dto.name,
        name_am: dto.name_am,
        description: dto.description,
        parent_id: dto.parent_id,
        framework: dto.framework,
        subject: dto.subject,
        grade: dto.grade,
        position: dto.position,
        is_active: dto.is_active,
      },
    });
    this.clearCache();
    return row;
  }

  /** Deletes an unused skill; one with tags, questions or learner records is switched off. */
  async remove(id: string) {
    const skill = await this.prisma.skill.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            children: true,
            lessons: true,
            quizQuestions: true,
            bankQuestions: true,
          },
        },
      },
    });
    if (!skill) throw new NotFoundException('Skill not found');
    const used =
      Object.values(skill._count).some((n) => n > 0) ||
      (await this.prisma.skillMastery.count({ where: { skill_id: id } })) > 0;
    if (used) {
      await this.prisma.skill.update({
        where: { id },
        data: { is_active: false },
      });
      this.clearCache();
      return { deleted: false, deactivated: true };
    }
    await this.prisma.skill.delete({ where: { id } });
    this.clearCache();
    return { deleted: true, deactivated: false };
  }

  /**
   * Adds or updates skills by slug. Parents may appear anywhere in the list (or exist already).
   * Nothing is deleted.
   */
  async import(rows: SkillImportRow[]) {
    for (const r of rows) this.checkSlug(r.slug);
    const slugs = new Set(rows.map((r) => r.slug));
    if (slugs.size !== rows.length) {
      throw new BadRequestException('A slug appears twice in the list');
    }
    const existing = new Map(
      (
        await this.prisma.skill.findMany({ select: { id: true, slug: true } })
      ).map((s) => [s.slug, s.id]),
    );
    for (const r of rows) {
      if (
        r.parent_slug &&
        !slugs.has(r.parent_slug) &&
        !existing.has(r.parent_slug)
      ) {
        throw new BadRequestException(
          `Parent "${r.parent_slug}" of "${r.slug}" is not in the list or the map`,
        );
      }
    }
    // Parents before children
    const ordered: SkillImportRow[] = [];
    const placed = new Set(existing.keys());
    let pending = [...rows];
    while (pending.length) {
      const next = pending.filter(
        (r) =>
          !r.parent_slug ||
          placed.has(r.parent_slug) ||
          !slugs.has(r.parent_slug),
      );
      if (next.length === 0) {
        throw new BadRequestException('The parents in the list form a loop');
      }
      for (const r of next) {
        ordered.push(r);
        placed.add(r.slug);
      }
      pending = pending.filter((r) => !next.includes(r));
    }
    let created = 0;
    let updated = 0;
    await this.prisma.$transaction(async (tx) => {
      const ids = new Map(existing);
      for (const r of ordered) {
        const data = {
          name: r.name,
          name_am: r.name_am ?? null,
          description: r.description ?? null,
          parent_id: r.parent_slug ? (ids.get(r.parent_slug) ?? null) : null,
          framework: r.framework ?? 'curriculum',
          subject: r.subject ?? null,
          grade: r.grade ?? null,
          position: r.position ?? 0,
        };
        if (ids.has(r.slug)) {
          await tx.skill.update({ where: { slug: r.slug }, data });
          updated++;
        } else {
          const row = await tx.skill.create({
            data: { slug: r.slug, ...data },
          });
          ids.set(r.slug, row.id);
          created++;
        }
      }
    });
    this.clearCache();
    return { created, updated };
  }

  // ── Instructors: tag lessons and quiz questions ────────────────────────────

  async assertMayEditCourse(
    courseId: string,
    user: { id: string; role: string },
  ) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { instructor: { select: { user_id: true } } },
    });
    if (!course) throw new NotFoundException('Course not found');
    if (user.role === 'admin' || course.instructor?.user_id === user.id) return;
    throw new ForbiddenException('Only the course instructor can tag it');
  }

  private async validSkillIds(ids: string[]): Promise<string[]> {
    const unique = [...new Set(ids)];
    const all = await this.all();
    const active = new Set(all.filter((s) => s.is_active).map((s) => s.id));
    const missing = unique.filter((id) => !active.has(id));
    if (missing.length) {
      throw new BadRequestException(`Unknown skill: ${missing[0]}`);
    }
    return unique;
  }

  async courseTags(courseId: string, user: { id: string; role: string }) {
    await this.assertMayEditCourse(courseId, user);
    const lessons = await this.prisma.courseLesson.findMany({
      where: { course_id: courseId },
      orderBy: { position: 'asc' },
      select: {
        id: true,
        title: true,
        position: true,
        skills: { select: { skill_id: true } },
        quiz: {
          select: {
            id: true,
            title: true,
            questions: {
              orderBy: { position: 'asc' },
              select: {
                id: true,
                question: true,
                skills: { select: { skill_id: true } },
              },
            },
          },
        },
      },
    });
    return {
      course_id: courseId,
      lessons: lessons.map((l) => ({
        id: l.id,
        title: l.title,
        position: l.position,
        skill_ids: l.skills.map((s) => s.skill_id),
        quiz: l.quiz
          ? {
              id: l.quiz.id,
              title: l.quiz.title,
              questions: l.quiz.questions.map((q) => ({
                id: q.id,
                question: q.question,
                skill_ids: q.skills.map((s) => s.skill_id),
              })),
            }
          : null,
      })),
    };
  }

  async tagLesson(
    lessonId: string,
    skillIds: string[],
    user: { id: string; role: string },
  ) {
    const lesson = await this.prisma.courseLesson.findUnique({
      where: { id: lessonId },
      select: { course_id: true },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');
    await this.assertMayEditCourse(lesson.course_id, user);
    const ids = await this.validSkillIds(skillIds);
    await this.prisma.$transaction([
      this.prisma.lessonSkill.deleteMany({ where: { lesson_id: lessonId } }),
      this.prisma.lessonSkill.createMany({
        data: ids.map((skill_id) => ({ lesson_id: lessonId, skill_id })),
      }),
    ]);
    return { lesson_id: lessonId, skill_ids: ids };
  }

  async tagQuestion(
    questionId: string,
    skillIds: string[],
    user: { id: string; role: string },
  ) {
    const q = await this.prisma.quizQuestion.findUnique({
      where: { id: questionId },
      select: { quiz: { select: { lesson: { select: { course_id: true } } } } },
    });
    if (!q) throw new NotFoundException('Question not found');
    await this.assertMayEditCourse(q.quiz.lesson.course_id, user);
    const ids = await this.validSkillIds(skillIds);
    await this.prisma.$transaction([
      this.prisma.questionSkill.deleteMany({
        where: { question_id: questionId },
      }),
      this.prisma.questionSkill.createMany({
        data: ids.map((skill_id) => ({ question_id: questionId, skill_id })),
      }),
    ]);
    return { question_id: questionId, skill_ids: ids };
  }

  /** Skills a course teaches: those on its lessons and on its quiz questions. */
  async courseSkillIds(courseId: string): Promise<string[]> {
    const [lessonTags, questionTags] = await Promise.all([
      this.prisma.lessonSkill.findMany({
        where: { lesson: { course_id: courseId } },
        select: { skill_id: true },
      }),
      this.prisma.questionSkill.findMany({
        where: { question: { quiz: { lesson: { course_id: courseId } } } },
        select: { skill_id: true },
      }),
    ]);
    return [
      ...new Set([...lessonTags, ...questionTags].map((t) => t.skill_id)),
    ];
  }
}
