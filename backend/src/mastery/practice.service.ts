import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomInt } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { isAnswerCorrect } from '../quiz/grading';
import { MasteryService } from './mastery.service';
import { SkillsService } from './skills.service';
import {
  DEFAULT_BKT,
  PLACEMENT_BKT,
  SKIP_THRESHOLD,
  SkillChoice,
  ability,
  adaptiveOrder,
  guessChance,
  pickByDifficulty,
  placementNext,
  recall,
  reviewOrder,
  updateKnown,
} from './mastery-model';

export type PracticeKind = 'review' | 'adaptive' | 'placement';

interface Item {
  ref: string;
  skill_id: string;
}

interface PlacementState {
  skills: Record<string, { p: number; asked: number }>;
}

type BankRow = Prisma.BankQuestionGetPayload<object>;
type BankRowWithPurpose = Prisma.BankQuestionGetPayload<{
  include: { bank: { select: { purpose: true } } };
}>;

const REVIEW_SIZE = 10;
const ADAPTIVE_SIZE = 10;
const PLACEMENT_MAX = 15;
/** A question answered right this recently isn't picked again for review. */
const RECENT_HOURS = 72;
/** Answers made offline may arrive late, but not from the future or from long ago. */
const MAX_OFFLINE_AGE_MS = 30 * 24 * 3_600_000;

function shuffle<T>(list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Daily review, adaptive practice and placement tests (phase A). */
@Injectable()
export class PracticeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly skills: SkillsService,
    private readonly mastery: MasteryService,
  ) {}

  // ── Which questions a learner may practise ────────────────────────────────

  private async courseIdsWithAccess(userId: string): Promise<string[]> {
    const rows = await this.prisma.coursePurchase.findMany({
      where: { user_id: userId, access_revoked_at: null },
      select: { course_id: true },
    });
    return rows.map((r) => r.course_id);
  }

  /** Published practice questions for these skills, from public banks and the learner's courses. */
  private async questionsFor(
    userId: string,
    skillIds: string[],
  ): Promise<BankRow[]> {
    if (skillIds.length === 0) return [];
    const courses = await this.courseIdsWithAccess(userId);
    return this.prisma.bankQuestion.findMany({
      where: {
        skill_id: { in: skillIds },
        status: 'published',
        bank: {
          status: 'published',
          purpose: 'practice',
          OR: [{ course_id: null }, { course_id: { in: courses } }],
        },
      },
    });
  }

  private async recentRefs(userId: string): Promise<Set<string>> {
    const since = new Date(Date.now() - RECENT_HOURS * 3_600_000);
    const rows = await this.prisma.practiceAnswer.findMany({
      where: {
        session: { user_id: userId },
        answered_at: { gte: since },
        is_correct: true,
      },
      select: { item_ref: true },
    });
    return new Set(rows.map((r) => r.item_ref));
  }

  private async choices(
    userId: string,
    skillIds: string[],
    now: Date,
  ): Promise<SkillChoice[]> {
    const rows = await this.prisma.skillMastery.findMany({
      where: { user_id: userId, skill_id: { in: skillIds } },
    });
    const mine = new Map(rows.map((r) => [r.skill_id, r]));
    return skillIds.map((id) => {
      const r = mine.get(id);
      return {
        skill_id: id,
        p_known: r ? r.p_known : DEFAULT_BKT.pInit,
        attempts: r ? r.attempts : 0,
        recall: r ? recall(r.last_seen_at, r.half_life_h, now) : 0,
      };
    });
  }

  /** Skills in scope: a course's tagged skills, a subtree's leaves, or everything practised. */
  private async scope(
    userId: string,
    opts: { course_id?: string; skill_id?: string },
  ): Promise<string[]> {
    const all = await this.skills.all();
    if (opts.skill_id) {
      if (!all.some((s) => s.id === opts.skill_id && s.is_active)) {
        throw new NotFoundException('Skill not found');
      }
      return this.skills.leafIds(
        all,
        this.skills.descendantIds(all, opts.skill_id),
      );
    }
    if (opts.course_id) {
      const ids = await this.skills.courseSkillIds(opts.course_id);
      const expanded = ids.flatMap((id) => this.skills.descendantIds(all, id));
      return this.skills.leafIds(all, [...new Set(expanded)]);
    }
    const rows = await this.prisma.skillMastery.findMany({
      where: { user_id: userId, attempts: { gt: 0 } },
      select: { skill_id: true },
    });
    return this.skills.leafIds(
      all,
      rows.map((r) => r.skill_id),
    );
  }

  /** One question per skill in the given order, cycling until the session is full. */
  private pick(
    order: SkillChoice[],
    pool: BankRow[],
    avoid: Set<string>,
    size: number,
    perSkill = 2,
  ): Item[] {
    const bySkill = new Map<string, BankRow[]>();
    for (const q of shuffle(pool)) {
      const list = bySkill.get(q.skill_id!) ?? [];
      list.push(q);
      bySkill.set(q.skill_id!, list);
    }
    const items: Item[] = [];
    const used = new Set<string>();
    const avoidIds = new Set(
      [...avoid].filter((r) => r.startsWith('bank:')).map((r) => r.slice(5)),
    );
    for (let round = 0; round < perSkill && items.length < size; round++) {
      for (const s of order) {
        if (items.length >= size) break;
        const candidates = (bySkill.get(s.skill_id) ?? []).filter(
          (q) => !used.has(q.id),
        );
        const q = pickByDifficulty(candidates, ability(s.p_known), avoidIds);
        if (!q) continue;
        used.add(q.id);
        items.push({ ref: `bank:${q.id}`, skill_id: s.skill_id });
      }
    }
    return items;
  }

  // ── Sessions ───────────────────────────────────────────────────────────────

  async summary(userId: string, now = new Date()) {
    const rows = await this.prisma.skillMastery.findMany({
      where: { user_id: userId, attempts: { gt: 0 } },
      select: { skill_id: true, next_review_at: true },
    });
    const due = rows.filter((r) => r.next_review_at && r.next_review_at <= now);
    const courses = await this.prisma.course.findMany({
      where: {
        id: { in: await this.courseIdsWithAccess(userId) },
        lessons: { some: { skills: { some: {} } } },
      },
      select: { id: true, title: true, slug: true },
      take: 20,
    });
    const open = await this.prisma.practiceSession.findFirst({
      where: {
        user_id: userId,
        status: 'open',
        kind: { in: ['review', 'adaptive'] },
      },
      orderBy: { started_at: 'desc' },
      select: { id: true, kind: true, answered: true, max_items: true },
    });
    const today = new Date(now);
    today.setUTCHours(0, 0, 0, 0);
    const doneToday = await this.prisma.practiceSession.count({
      where: {
        user_id: userId,
        kind: 'review',
        status: 'finished',
        finished_at: { gte: today },
      },
    });
    return {
      due_skills: due.length,
      practised_skills: rows.length,
      reviewed_today: doneToday > 0,
      open_session: open,
      courses,
    };
  }

  async start(
    userId: string,
    dto: {
      kind: PracticeKind;
      course_id?: string;
      skill_id?: string;
      offline?: boolean;
    },
    now = new Date(),
  ) {
    if (dto.course_id) await this.assertCourseAccess(userId, dto.course_id);
    if (dto.kind === 'placement') return this.startPlacement(userId, dto, now);
    const skillIds = await this.scope(userId, dto);
    const choices = await this.choices(userId, skillIds, now);
    const order =
      dto.kind === 'review' ? reviewOrder(choices) : adaptiveOrder(choices);
    const pool = await this.questionsFor(
      userId,
      order.map((o) => o.skill_id),
    );
    const avoid = await this.recentRefs(userId);
    const size = dto.kind === 'review' ? REVIEW_SIZE : ADAPTIVE_SIZE;
    const items = this.pick(order, pool, avoid, size);
    if (items.length === 0) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code:
          dto.kind === 'review' ? 'NOTHING_TO_REVIEW' : 'NO_PRACTICE_QUESTIONS',
        message:
          dto.kind === 'review'
            ? 'Nothing to review yet. Practise or take a quiz first.'
            : 'There are no practice questions for these skills yet.',
      });
    }
    const session = await this.prisma.practiceSession.create({
      data: {
        user_id: userId,
        kind: dto.kind,
        course_id: dto.course_id ?? null,
        skill_id: dto.skill_id ?? null,
        items: items as unknown as Prisma.InputJsonValue,
        max_items: items.length,
        result: { offline: !!dto.offline },
      },
    });
    return this.view(session.id, userId, !!dto.offline);
  }

  private async assertCourseAccess(userId: string, courseId: string) {
    const ok = await this.prisma.coursePurchase.findFirst({
      where: { user_id: userId, course_id: courseId, access_revoked_at: null },
      select: { id: true },
    });
    if (!ok) throw new NotFoundException('Course not found');
  }

  private async load(sessionId: string, userId: string) {
    const s = await this.prisma.practiceSession.findFirst({
      where: { id: sessionId, user_id: userId },
    });
    if (!s) throw new NotFoundException('Practice session not found');
    return s;
  }

  private async questions(
    refs: string[],
  ): Promise<Map<string, BankRowWithPurpose>> {
    const ids = refs
      .filter((r) => r.startsWith('bank:'))
      .map((r) => r.slice(5));
    const rows = ids.length
      ? await this.prisma.bankQuestion.findMany({
          where: { id: { in: ids } },
          include: { bank: { select: { purpose: true } } },
        })
      : [];
    return new Map(rows.map((r) => [`bank:${r.id}`, r]));
  }

  /**
   * The session as the app shows it. With `withAnswers` (an offline download of practice
   * questions) each item carries its answer and explanation, so the phone can give feedback
   * without a connection; the server still grades every answer again when it syncs.
   */
  async view(sessionId: string, userId: string, withAnswers = false) {
    const s = await this.load(sessionId, userId);
    const items = s.items as unknown as Item[];
    const qs = await this.questions(items.map((i) => i.ref));
    const all = await this.skills.all();
    const names = new Map(all.map((n) => [n.id, n]));
    const answered = await this.prisma.practiceAnswer.findMany({
      where: { session_id: s.id },
      select: { item_ref: true, is_correct: true, answer: true },
    });
    const done = new Map(answered.map((a) => [a.item_ref, a]));
    const offline = ((s.result ?? {}) as { offline?: boolean }).offline;
    return {
      id: s.id,
      kind: s.kind,
      status: s.status,
      course_id: s.course_id,
      skill_id: s.skill_id,
      answered: s.answered,
      correct: s.correct,
      max_items: s.max_items,
      started_at: s.started_at,
      finished_at: s.finished_at,
      result: s.status === 'finished' ? this.publicResult(s.result) : null,
      items: items.map((i) => {
        const q = qs.get(i.ref);
        const node = names.get(i.skill_id);
        const a = done.get(i.ref);
        const reveal =
          !!q &&
          q.bank.purpose === 'practice' &&
          ((withAnswers && offline) || !!a);
        return {
          ref: i.ref,
          skill_id: i.skill_id,
          skill_name: node?.name ?? '',
          skill_name_am: node?.name_am ?? null,
          type: q?.type ?? 'multiple_choice',
          stem: q?.stem ?? '',
          options: q?.options ?? [],
          answered: a ? { answer: a.answer, is_correct: a.is_correct } : null,
          ...(reveal
            ? {
                correct: q.correct,
                accepted_answers: q.accepted_answers,
                explanation: q.explanation,
              }
            : {}),
        };
      }),
    };
  }

  private publicResult(result: Prisma.JsonValue | null) {
    if (!result || typeof result !== 'object' || Array.isArray(result))
      return null;
    const {
      offline: _offline,
      placement: _placement,
      ...rest
    } = result as Record<string, unknown>;
    return rest;
  }

  private grade(q: BankRow, answer: string): boolean {
    return (
      answer.trim() !== '' &&
      isAnswerCorrect(
        {
          type: q.type,
          correct: q.correct,
          accepted: q.accepted_answers,
          points: 1,
          explanation: q.explanation,
        },
        answer,
      )
    );
  }

  /**
   * Grades a batch of answers (one, or a queue that built up offline). Each answer has an id made
   * by the app, so a batch sent twice counts once.
   */
  async answer(
    sessionId: string,
    userId: string,
    answers: {
      client_id: string;
      ref: string;
      answer: string;
      answered_at?: string;
    }[],
    now = new Date(),
  ) {
    const s = await this.load(sessionId, userId);
    if (s.kind === 'placement') {
      throw new BadRequestException('Answer placement questions one at a time');
    }
    if (s.status !== 'open') {
      throw new ConflictException({
        statusCode: 409,
        code: 'PRACTICE_CLOSED',
        message: 'This practice session has ended',
      });
    }
    const items = s.items as unknown as Item[];
    const inSession = new Map(items.map((i) => [i.ref, i]));
    const qs = await this.questions(items.map((i) => i.ref));
    const existing = await this.prisma.practiceAnswer.findMany({
      where: { session_id: s.id },
      select: { client_id: true, item_ref: true },
    });
    const seenClient = new Set(existing.map((e) => e.client_id));
    const seenRef = new Set(existing.map((e) => e.item_ref));
    const results: {
      client_id: string;
      ref: string;
      is_correct: boolean;
      correct: string;
      accepted_answers: string[];
      explanation: string | null;
      duplicate: boolean;
    }[] = [];
    const fresh: {
      client_id: string;
      item: Item;
      q: BankRow;
      answer: string;
      at: Date;
      is_correct: boolean;
    }[] = [];
    for (const a of answers) {
      const item = inSession.get(a.ref);
      const q = qs.get(a.ref);
      if (!item || !q)
        throw new BadRequestException(`Not in this session: ${a.ref}`);
      const is_correct = this.grade(q, a.answer);
      const duplicate = seenClient.has(a.client_id) || seenRef.has(a.ref);
      results.push({
        client_id: a.client_id,
        ref: a.ref,
        is_correct,
        correct: q.correct,
        accepted_answers: q.accepted_answers,
        explanation: q.explanation,
        duplicate,
      });
      if (duplicate) continue;
      seenClient.add(a.client_id);
      seenRef.add(a.ref);
      fresh.push({
        client_id: a.client_id,
        item,
        q,
        answer: a.answer,
        at: this.when(a.answered_at, s.started_at, now),
        is_correct,
      });
    }
    if (fresh.length) {
      await this.prisma.$transaction(async (tx) => {
        const created = await tx.practiceAnswer.createMany({
          data: fresh.map((f) => ({
            session_id: s.id,
            client_id: f.client_id,
            item_ref: f.item.ref,
            skill_id: f.item.skill_id,
            answer: f.answer,
            is_correct: f.is_correct,
            answered_at: f.at,
          })),
          skipDuplicates: true,
        });
        if (created.count !== fresh.length) {
          throw new ConflictException('These answers were already saved');
        }
        await tx.practiceSession.update({
          where: { id: s.id },
          data: {
            answered: { increment: fresh.length },
            correct: { increment: fresh.filter((f) => f.is_correct).length },
          },
        });
      });
      await this.mastery.recordAnswers(
        userId,
        s.kind === 'review' ? 'review' : 'practice',
        fresh.map((f) => ({
          item_ref: f.item.ref,
          skill_ids: [f.item.skill_id],
          correct: f.is_correct,
          type: f.q.type,
          option_count: f.q.options.length,
          at: f.at,
          course_id: s.course_id,
        })),
      );
    }
    const after = await this.load(sessionId, userId);
    const finished = after.answered >= after.max_items;
    if (finished && after.status === 'open')
      await this.finish(sessionId, userId);
    return {
      results,
      answered: after.answered,
      correct: after.correct,
      max_items: after.max_items,
      finished,
    };
  }

  /** Device time of an offline answer, kept within the session's life. */
  private when(
    answeredAt: string | undefined,
    startedAt: Date,
    now: Date,
  ): Date {
    if (!answeredAt) return now;
    const t = new Date(answeredAt);
    if (Number.isNaN(t.getTime())) return now;
    const min = Math.max(
      startedAt.getTime() - 60_000,
      now.getTime() - MAX_OFFLINE_AGE_MS,
    );
    return new Date(Math.min(now.getTime(), Math.max(min, t.getTime())));
  }

  async finish(sessionId: string, userId: string) {
    const s = await this.load(sessionId, userId);
    if (s.status !== 'open') return this.view(sessionId, userId);
    const answers = await this.prisma.practiceAnswer.findMany({
      where: { session_id: s.id },
      select: { skill_id: true, is_correct: true },
    });
    const skillIds = [
      ...new Set(
        answers.map((a) => a.skill_id).filter((x): x is string => !!x),
      ),
    ];
    const rows = skillIds.length
      ? await this.prisma.skillMastery.findMany({
          where: { user_id: userId, skill_id: { in: skillIds } },
          select: { skill_id: true, p_known: true, mastered_at: true },
        })
      : [];
    const result = {
      ...((s.result ?? {}) as object),
      answered: s.answered,
      correct: s.correct,
      skills: rows.map((r) => ({
        skill_id: r.skill_id,
        p_known: Math.round(r.p_known * 100) / 100,
        mastered: !!r.mastered_at,
      })),
    };
    await this.prisma.practiceSession.update({
      where: { id: s.id },
      data: { status: 'finished', finished_at: new Date(), result },
    });
    await this.mastery.recordEvent(this.prisma, userId, {
      kind: 'session_finished',
      source: s.kind === 'review' ? 'review' : 'practice',
      course_id: s.course_id,
      skill_ids: skillIds,
      value: s.answered ? s.correct / s.answered : null,
    });
    return this.view(sessionId, userId);
  }

  // ── Placement ──────────────────────────────────────────────────────────────

  private async startPlacement(
    userId: string,
    dto: { course_id?: string; skill_id?: string },
    now: Date,
  ) {
    if (!dto.course_id && !dto.skill_id) {
      throw new BadRequestException(
        'A placement test needs a course or a subject',
      );
    }
    const skillIds = await this.scope(userId, dto);
    const pool = await this.questionsFor(userId, skillIds);
    const withQuestions = new Set(pool.map((q) => q.skill_id!));
    const testable = skillIds.filter((id) => withQuestions.has(id));
    if (testable.length === 0) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: 'NO_PRACTICE_QUESTIONS',
        message: 'There are no questions for a placement test here yet.',
      });
    }
    const choices = await this.choices(userId, testable, now);
    const state: PlacementState = { skills: {} };
    for (const c of choices) {
      // Earlier evidence is kept; a skill never answered starts undecided
      state.skills[c.skill_id] = {
        p: c.attempts > 0 ? c.p_known : PLACEMENT_BKT.pInit,
        asked: 0,
      };
    }
    const session = await this.prisma.practiceSession.create({
      data: {
        user_id: userId,
        kind: 'placement',
        course_id: dto.course_id ?? null,
        skill_id: dto.skill_id ?? null,
        items: [],
        max_items: Math.min(PLACEMENT_MAX, testable.length * 2),
        result: { placement: state } as unknown as Prisma.InputJsonValue,
      },
    });
    const next = await this.nextPlacementItem(session.id, userId, state, []);
    return { ...(await this.view(session.id, userId)), next };
  }

  private async nextPlacementItem(
    sessionId: string,
    userId: string,
    state: PlacementState,
    items: Item[],
  ) {
    const skillId = placementNext(
      Object.entries(state.skills).map(([skill_id, v]) => ({
        skill_id,
        p_known: v.p,
        asked: v.asked,
      })),
    );
    if (!skillId) return null;
    const used = new Set(items.map((i) => i.ref.slice(5)));
    const pool = (await this.questionsFor(userId, [skillId])).filter(
      (q) => !used.has(q.id),
    );
    const q = pickByDifficulty(
      shuffle(pool),
      ability(state.skills[skillId].p),
      new Set(),
    );
    if (!q) {
      state.skills[skillId].asked = 2; // nothing left to ask about it
      return this.nextPlacementItem(sessionId, userId, state, items);
    }
    const item = { ref: `bank:${q.id}`, skill_id: skillId };
    await this.prisma.practiceSession.update({
      where: { id: sessionId },
      data: {
        items: [...items, item] as unknown as Prisma.InputJsonValue,
        result: { placement: state } as unknown as Prisma.InputJsonValue,
      },
    });
    const node = (await this.skills.all()).find((s) => s.id === skillId);
    return {
      ref: item.ref,
      skill_id: skillId,
      skill_name: node?.name ?? '',
      skill_name_am: node?.name_am ?? null,
      type: q.type,
      stem: q.stem,
      options: q.options,
    };
  }

  async placementAnswer(
    sessionId: string,
    userId: string,
    dto: { ref: string; answer: string },
  ) {
    const s = await this.load(sessionId, userId);
    if (s.kind !== 'placement')
      throw new BadRequestException('Not a placement test');
    if (s.status !== 'open') {
      throw new ConflictException({
        statusCode: 409,
        code: 'PRACTICE_CLOSED',
        message: 'This placement test has ended',
      });
    }
    const items = s.items as unknown as Item[];
    const last = items[items.length - 1];
    if (!last || last.ref !== dto.ref) {
      throw new BadRequestException('Answer the question that is showing');
    }
    const already = await this.prisma.practiceAnswer.findFirst({
      where: { session_id: s.id, item_ref: dto.ref },
    });
    if (already)
      throw new ConflictException('This question is already answered');
    const q = (await this.questions([dto.ref])).get(dto.ref);
    if (!q) throw new NotFoundException('Question not found');
    const isCorrect = this.grade(q, dto.answer);
    const now = new Date();
    const state = ((s.result ?? {}) as unknown as { placement: PlacementState })
      .placement;
    const entry = state.skills[last.skill_id];
    entry.p = updateKnown(
      entry.p,
      isCorrect,
      guessChance(q.type, q.options.length),
      PLACEMENT_BKT,
    );
    entry.asked += 1;
    await this.prisma.$transaction([
      this.prisma.practiceAnswer.create({
        data: {
          session_id: s.id,
          client_id: `placement-${items.length}`,
          item_ref: dto.ref,
          skill_id: last.skill_id,
          answer: dto.answer,
          is_correct: isCorrect,
          answered_at: now,
        },
      }),
      this.prisma.practiceSession.update({
        where: { id: s.id },
        data: {
          answered: { increment: 1 },
          correct: { increment: isCorrect ? 1 : 0 },
          result: { placement: state } as unknown as Prisma.InputJsonValue,
        },
      }),
    ]);
    await this.mastery.recordAnswers(
      userId,
      'placement',
      [
        {
          item_ref: dto.ref,
          skill_ids: [last.skill_id],
          correct: isCorrect,
          type: q.type,
          option_count: q.options.length,
          at: now,
          course_id: s.course_id,
        },
      ],
      PLACEMENT_BKT,
    );
    const feedback = {
      is_correct: isCorrect,
      correct: q.correct,
      accepted_answers: q.accepted_answers,
      explanation: q.explanation,
    };
    const answered = s.answered + 1;
    const next =
      answered < s.max_items
        ? await this.nextPlacementItem(s.id, userId, state, items)
        : null;
    if (next) return { feedback, next, done: null };
    return {
      feedback,
      next: null,
      done: await this.finishPlacement(s.id, userId, state),
    };
  }

  private async finishPlacement(
    sessionId: string,
    userId: string,
    state: PlacementState,
  ) {
    const s = await this.load(sessionId, userId);
    const known = Object.entries(state.skills)
      .filter(([, v]) => v.asked > 0 && v.p >= SKIP_THRESHOLD)
      .map(([id]) => id);
    const toLearn = Object.entries(state.skills)
      .filter(([, v]) => v.asked > 0 && v.p < SKIP_THRESHOLD)
      .map(([id]) => id);
    let skippable: { id: string; title: string }[] = [];
    if (s.course_id) {
      const view = await this.mastery.courseView(userId, s.course_id);
      skippable = view.lessons
        .filter((l) => l.can_skip)
        .map((l) => ({ id: l.id, title: l.title }));
    }
    const result = {
      placement: state,
      answered: s.answered,
      correct: s.correct,
      known_skill_ids: known,
      to_learn_skill_ids: toLearn,
      skippable_lessons: skippable,
    };
    await this.prisma.practiceSession.update({
      where: { id: s.id },
      data: {
        status: 'finished',
        finished_at: new Date(),
        result: result as unknown as Prisma.InputJsonValue,
      },
    });
    await this.mastery.recordEvent(this.prisma, userId, {
      kind: 'placement_finished',
      source: 'placement',
      course_id: s.course_id,
      skill_ids: Object.keys(state.skills),
      value: known.length,
    });
    return this.publicResult(result as unknown as Prisma.JsonValue);
  }

  async history(userId: string) {
    return this.prisma.practiceSession.findMany({
      where: { user_id: userId },
      orderBy: { started_at: 'desc' },
      take: 30,
      select: {
        id: true,
        kind: true,
        status: true,
        course_id: true,
        answered: true,
        correct: true,
        max_items: true,
        started_at: true,
        finished_at: true,
      },
    });
  }
}
