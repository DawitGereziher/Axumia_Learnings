import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SkillsService } from './skills.service';
import {
  BktParams,
  DEFAULT_BKT,
  MasteryState,
  SKIP_THRESHOLD,
  applyAnswer,
  guessChance,
  initialState,
  recall,
  skillStatus,
} from './mastery-model';

export type EventSource =
  'quiz' | 'practice' | 'review' | 'placement' | 'exam' | 'lesson' | 'tutor';

export interface AnswerEvidence {
  item_ref: string;
  skill_ids: string[];
  correct: boolean;
  /** Question type and option count, for the guess chance */
  type: string;
  option_count: number;
  at: Date;
  course_id?: string | null;
  lesson_id?: string | null;
}

type Db = PrismaService | Prisma.TransactionClient;

/**
 * Turns learning events into the learner model (phase A). Every answer becomes an event row
 * and moves mastery of the skills it is tagged with.
 */
@Injectable()
export class MasteryService {
  private readonly logger = new Logger(MasteryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly skills: SkillsService,
  ) {}

  /** Writes events and updates mastery in one transaction. Answers apply in device time order. */
  async recordAnswers(
    userId: string,
    source: EventSource,
    answers: AnswerEvidence[],
    params: BktParams = DEFAULT_BKT,
  ): Promise<Map<string, MasteryState>> {
    const result = new Map<string, MasteryState>();
    if (answers.length === 0) return result;
    const sorted = [...answers].sort((a, b) => a.at.getTime() - b.at.getTime());
    const skillIds = [...new Set(sorted.flatMap((a) => a.skill_ids))];
    await this.prisma.$transaction(async (tx) => {
      await tx.learningEvent.createMany({
        data: sorted.map((a) => ({
          user_id: userId,
          kind: 'answer',
          source,
          course_id: a.course_id ?? null,
          lesson_id: a.lesson_id ?? null,
          skill_ids: a.skill_ids,
          item_ref: a.item_ref,
          correct: a.correct,
          occurred_at: a.at,
        })),
      });
      if (skillIds.length === 0) return;
      const states = await this.lockStates(tx, userId, skillIds, params);
      for (const a of sorted) {
        const guess = guessChance(a.type, a.option_count);
        for (const skillId of a.skill_ids) {
          const s = states.get(skillId)!;
          states.set(
            skillId,
            applyAnswer(s, { correct: a.correct, guess, at: a.at }, params),
          );
        }
      }
      for (const [skillId, s] of states) {
        await tx.skillMastery.update({
          where: { user_id_skill_id: { user_id: userId, skill_id: skillId } },
          data: {
            p_known: s.p_known,
            attempts: s.attempts,
            correct: s.correct,
            last_seen_at: s.last_seen_at,
            half_life_h: s.half_life_h,
            next_review_at: s.next_review_at,
            mastered_at: s.mastered_at,
          },
        });
        result.set(skillId, s);
      }
    });
    return result;
  }

  /** Makes sure a row exists for each skill, then locks them, so two answers never race. */
  private async lockStates(
    tx: Prisma.TransactionClient,
    userId: string,
    skillIds: string[],
    params: BktParams,
  ): Promise<Map<string, MasteryState>> {
    await tx.skillMastery.createMany({
      data: skillIds.map((skill_id) => ({
        user_id: userId,
        skill_id,
        p_known: params.pInit,
      })),
      skipDuplicates: true,
    });
    const rows = await tx.$queryRaw<
      {
        skill_id: string;
        p_known: number;
        attempts: number;
        correct: number;
        last_seen_at: Date | null;
        half_life_h: number;
        next_review_at: Date | null;
        mastered_at: Date | null;
      }[]
    >`SELECT skill_id, p_known, attempts, correct, last_seen_at, half_life_h, next_review_at, mastered_at
      FROM skill_masteries
      WHERE user_id = ${userId}::uuid AND skill_id IN (${Prisma.join(
        skillIds.map((id) => Prisma.sql`${id}::uuid`),
      )})
      FOR UPDATE`;
    const map = new Map<string, MasteryState>();
    for (const r of rows) {
      // A skill never answered before starts from this kind of evidence's prior
      const fresh = r.attempts === 0 ? initialState(params) : null;
      map.set(r.skill_id, {
        p_known: fresh ? fresh.p_known : Number(r.p_known),
        attempts: r.attempts,
        correct: r.correct,
        last_seen_at: r.last_seen_at,
        half_life_h: Number(r.half_life_h),
        next_review_at: r.next_review_at,
        mastered_at: r.mastered_at,
      });
    }
    return map;
  }

  /** Records an event that doesn't move mastery (a finished lesson, a placement result). */
  async recordEvent(
    db: Db,
    userId: string,
    event: {
      kind: string;
      source: EventSource;
      course_id?: string | null;
      lesson_id?: string | null;
      skill_ids?: string[];
      value?: number | null;
      at?: Date;
      metadata?: Prisma.InputJsonValue;
    },
  ) {
    await db.learningEvent.create({
      data: {
        user_id: userId,
        kind: event.kind,
        source: event.source,
        course_id: event.course_id ?? null,
        lesson_id: event.lesson_id ?? null,
        skill_ids: event.skill_ids ?? [],
        value: event.value ?? null,
        occurred_at: event.at ?? new Date(),
        metadata: event.metadata,
      },
    });
  }

  /**
   * After a graded quiz: each answer counts toward the skills of its question, or of the
   * lesson when the question has none. A failure is logged and never breaks the submission.
   */
  async fromQuiz(
    userId: string,
    quizId: string,
    graded: { question_id: string; is_correct: boolean }[],
    at: Date,
  ) {
    try {
      const quiz = await this.prisma.quiz.findUnique({
        where: { id: quizId },
        select: {
          lesson: {
            select: {
              id: true,
              course_id: true,
              skills: { select: { skill_id: true } },
            },
          },
          questions: {
            where: { id: { in: graded.map((g) => g.question_id) } },
            select: {
              id: true,
              type: true,
              options: true,
              skills: { select: { skill_id: true } },
            },
          },
        },
      });
      if (!quiz) return;
      const lessonSkills = quiz.lesson.skills.map((s) => s.skill_id);
      const byId = new Map(quiz.questions.map((q) => [q.id, q]));
      const answers: AnswerEvidence[] = [];
      for (const g of graded) {
        const q = byId.get(g.question_id);
        if (!q) continue;
        const own = q.skills.map((s) => s.skill_id);
        answers.push({
          item_ref: `quiz:${q.id}`,
          skill_ids: own.length ? own : lessonSkills,
          correct: g.is_correct,
          type: q.type,
          option_count: q.options.length,
          at,
          course_id: quiz.lesson.course_id,
          lesson_id: quiz.lesson.id,
        });
      }
      await this.recordAnswers(userId, 'quiz', answers);
    } catch (err) {
      this.logger.error(
        'Recording quiz answers for mastery failed',
        err instanceof Error ? err.stack : String(err),
      );
    }
  }

  /** A finished lesson goes into the event stream (with its skills); mastery waits for answers. */
  async fromLesson(userId: string, lessonId: string) {
    try {
      const lesson = await this.prisma.courseLesson.findUnique({
        where: { id: lessonId },
        select: { course_id: true, skills: { select: { skill_id: true } } },
      });
      if (!lesson) return;
      await this.recordEvent(this.prisma, userId, {
        kind: 'lesson_completed',
        source: 'lesson',
        course_id: lesson.course_id,
        lesson_id: lessonId,
        skill_ids: lesson.skills.map((s) => s.skill_id),
      });
    } catch (err) {
      this.logger.error(
        'Recording a finished lesson failed',
        err instanceof Error ? err.stack : String(err),
      );
    }
  }

  // ── What the learner sees ──────────────────────────────────────────────────

  async mine(
    userId: string,
    filter: { subject?: string; framework?: string },
    now = new Date(),
  ) {
    const all = await this.skills.all();
    const byId = new Map(all.map((s) => [s.id, s]));
    const rows = await this.prisma.skillMastery.findMany({
      where: { user_id: userId, attempts: { gt: 0 } },
    });
    const weekAgo = new Date(now.getTime() - 7 * 24 * 3_600_000);
    const items = rows
      .map((r) => {
        const skill = byId.get(r.skill_id);
        if (!skill || !skill.is_active) return null;
        if (filter.subject && skill.subject !== filter.subject) return null;
        if (filter.framework && skill.framework !== filter.framework)
          return null;
        const parent = skill.parent_id ? byId.get(skill.parent_id) : undefined;
        return {
          skill_id: r.skill_id,
          name: skill.name,
          name_am: skill.name_am,
          subject: skill.subject,
          grade: skill.grade,
          framework: skill.framework,
          unit: parent
            ? { id: parent.id, name: parent.name, name_am: parent.name_am }
            : null,
          p_known: Math.round(r.p_known * 100) / 100,
          attempts: r.attempts,
          correct: r.correct,
          recall:
            Math.round(recall(r.last_seen_at, r.half_life_h, now) * 100) / 100,
          status: skillStatus(r, now),
          last_seen_at: r.last_seen_at,
          next_review_at: r.next_review_at,
          mastered_at: r.mastered_at,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort(
        (a, b) =>
          (a.subject ?? '').localeCompare(b.subject ?? '') ||
          a.name.localeCompare(b.name),
      );
    const count = (s: string) => items.filter((i) => i.status === s).length;
    return {
      summary: {
        mastered: count('mastered'),
        learning: count('learning'),
        fading: count('fading'),
        due_for_review: items.filter(
          (i) => i.next_review_at && i.next_review_at <= now,
        ).length,
        mastered_this_week: items.filter(
          (i) => i.mastered_at && i.mastered_at >= weekAgo,
        ).length,
      },
      skills: items,
    };
  }

  /** Per lesson of a course: the learner's skills there, and whether the lesson looks known. */
  async courseView(userId: string, courseId: string, now = new Date()) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true, title: true },
    });
    if (!course) throw new NotFoundException('Course not found');
    const lessons = await this.prisma.courseLesson.findMany({
      where: { course_id: courseId, is_published: true },
      orderBy: { position: 'asc' },
      select: { id: true, title: true, skills: { select: { skill_id: true } } },
    });
    const skillIds = [
      ...new Set(lessons.flatMap((l) => l.skills.map((s) => s.skill_id))),
    ];
    const rows = skillIds.length
      ? await this.prisma.skillMastery.findMany({
          where: { user_id: userId, skill_id: { in: skillIds } },
        })
      : [];
    const mine = new Map(rows.map((r) => [r.skill_id, r]));
    const all = await this.skills.all();
    const names = new Map(all.map((s) => [s.id, s]));
    return {
      course,
      lessons: lessons.map((l) => {
        const skills = l.skills.map((s) => {
          const m = mine.get(s.skill_id);
          const node = names.get(s.skill_id);
          return {
            skill_id: s.skill_id,
            name: node?.name ?? '',
            name_am: node?.name_am ?? null,
            p_known: m ? Math.round(m.p_known * 100) / 100 : null,
            status: m ? skillStatus(m, now) : 'new',
          };
        });
        return {
          id: l.id,
          title: l.title,
          skills,
          // Known well enough to skip: every skill of the lesson, with evidence
          can_skip:
            skills.length > 0 &&
            skills.every(
              (s) => s.p_known !== null && s.p_known >= SKIP_THRESHOLD,
            ),
        };
      }),
    };
  }
}
