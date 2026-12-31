import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { isAnswerCorrect } from '../quiz/grading';
import { SkillsService } from '../mastery/skills.service';
import { AnswerEvidence, MasteryService } from '../mastery/mastery.service';
import { DEFAULT_BKT } from '../mastery/mastery-model';
import {
  drawQuestions,
  predictScore,
  Section,
  SkillState,
  studyPlan,
  weakestSkills,
} from './exam-model';

/** Answers saved this long after the deadline still count (slow networks). */
const GRACE_MS = 30_000;
/** A sitting needs at least this many questions, or this share of the blueprint. */
const MIN_QUESTIONS = 10;

export interface BlueprintInput {
  slug: string;
  title: string;
  title_am?: string | null;
  stream: string;
  subject: string;
  grade?: number;
  duration_min: number;
  question_count: number;
  sections?: { skill_id?: string; skill_slug?: string; count: number }[];
  pass_percent?: number;
  status?: string;
  format_note?: string | null;
}

type Attempt = Prisma.ExamAttemptGetPayload<{ include: { blueprint: true } }>;

function sectionsOf(json: Prisma.JsonValue): Section[] {
  if (!Array.isArray(json)) return [];
  return (json as { skill_id?: unknown; count?: unknown }[])
    .filter((s) => typeof s?.skill_id === 'string' && Number(s.count) > 0)
    .map((s) => ({
      skill_id: s.skill_id as string,
      count: Math.floor(Number(s.count)),
    }));
}

function answersOf(json: Prisma.JsonValue): Record<string, string> {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(json))
    if (typeof v === 'string') out[k] = v;
  return out;
}

/**
 * Timed Grade 12 mock exams (phase C, docs/EXAMS.md): blueprints say the subject, time and
 * questions per skill; sittings draw from published question banks, are timed by the server,
 * feed mastery, and come back with a predicted score and a study plan.
 */
@Injectable()
export class ExamsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly skills: SkillsService,
    private readonly mastery: MasteryService,
  ) {}

  // ── Pools and prediction ──────────────────────────────────────────────────

  private async subtrees(sections: Section[]) {
    const all = await this.skills.all();
    const map = new Map<string, Set<string>>();
    for (const s of sections)
      map.set(s.skill_id, new Set(this.skills.descendantIds(all, s.skill_id)));
    return map;
  }

  /** Published questions for a blueprint: its subject's banks, of its grade or no grade. */
  private async pool(bp: { subject: string; grade: number }) {
    return this.prisma.bankQuestion.findMany({
      where: {
        status: 'published',
        bank: {
          status: 'published',
          course_id: null,
          subject: bp.subject,
          OR: [{ grade: bp.grade }, { grade: null }],
        },
      },
      select: { id: true, skill_id: true },
    });
  }

  /** Mastery per section skill, pooled over the skill and everything under it. */
  private async sectionStates(userId: string, sections: Section[]) {
    const trees = await this.subtrees(sections);
    const ids = [...new Set([...trees.values()].flatMap((s) => [...s]))];
    const rows = ids.length
      ? await this.prisma.skillMastery.findMany({
          where: { user_id: userId, skill_id: { in: ids } },
          select: { skill_id: true, p_known: true, attempts: true },
        })
      : [];
    const states = new Map<string, SkillState>();
    for (const s of sections) {
      const tree = trees.get(s.skill_id)!;
      const mine = rows.filter((r) => tree.has(r.skill_id));
      const attempts = mine.reduce((n, r) => n + r.attempts, 0);
      if (attempts === 0) continue;
      const p = mine.reduce((n, r) => n + r.p_known * r.attempts, 0) / attempts;
      states.set(s.skill_id, { skill_id: s.skill_id, p_known: p, attempts });
    }
    return states;
  }

  async prediction(
    userId: string,
    bp: {
      id: string;
      sections: Prisma.JsonValue;
      question_count: number;
      pass_percent: number;
    },
  ) {
    const sections = sectionsOf(bp.sections);
    const states = await this.sectionStates(userId, sections);
    const mocks = await this.prisma.examAttempt.findMany({
      where: {
        user_id: userId,
        blueprint_id: bp.id,
        status: { in: ['submitted', 'expired'] },
        percent: { not: null },
      },
      orderBy: { submitted_at: 'desc' },
      take: 3,
      select: { percent: true },
    });
    const prediction = predictScore({
      sections,
      questionCount: bp.question_count,
      states,
      pInit: DEFAULT_BKT.pInit,
      recentMocks: mocks.map((m) => m.percent!),
      passPercent: bp.pass_percent,
    });
    const weak = weakestSkills(sections, states, DEFAULT_BKT.pInit);
    const all = await this.skills.all();
    const names = new Map(
      all.map((s) => [s.id, { name: s.name, name_am: s.name_am }]),
    );
    return {
      prediction,
      weak_skills: weak.map((w) => ({ ...w, ...names.get(w.skill_id) })),
      plan: studyPlan(weak).map((d) => ({
        ...d,
        skills: d.skill_ids.map((id) => ({ id, ...names.get(id) })),
      })),
    };
  }

  // ── Learner ───────────────────────────────────────────────────────────────

  async list(userId: string) {
    await this.expireOverdue(userId);
    const bps = await this.prisma.examBlueprint.findMany({
      where: { status: 'published' },
      orderBy: [{ stream: 'asc' }, { subject: 'asc' }],
    });
    const attempts = await this.prisma.examAttempt.findMany({
      where: { user_id: userId, blueprint_id: { in: bps.map((b) => b.id) } },
      orderBy: { started_at: 'desc' },
      select: {
        id: true,
        blueprint_id: true,
        status: true,
        percent: true,
        started_at: true,
        deadline_at: true,
      },
    });
    const out: Record<string, unknown>[] = [];
    for (const b of bps) {
      const mine = attempts.filter((a) => a.blueprint_id === b.id);
      const done = mine.filter((a) => a.percent !== null);
      out.push({
        id: b.id,
        slug: b.slug,
        title: b.title,
        title_am: b.title_am,
        stream: b.stream,
        subject: b.subject,
        duration_min: b.duration_min,
        question_count: b.question_count,
        available_questions: (await this.pool(b)).length,
        attempts: done.length,
        best_percent: done.length
          ? Math.max(...done.map((a) => a.percent!))
          : null,
        last_percent: done[0]?.percent ?? null,
        open_attempt: mine.find((a) => a.status === 'in_progress')?.id ?? null,
      });
    }
    return out;
  }

  async detail(userId: string, slug: string) {
    const bp = await this.prisma.examBlueprint.findFirst({
      where: { slug, status: 'published' },
    });
    if (!bp) throw new NotFoundException('Exam not found');
    const history = await this.prisma.examAttempt.findMany({
      where: {
        user_id: userId,
        blueprint_id: bp.id,
        status: { in: ['submitted', 'expired'] },
      },
      orderBy: { started_at: 'desc' },
      take: 10,
      select: {
        id: true,
        percent: true,
        correct: true,
        total: true,
        submitted_at: true,
        status: true,
      },
    });
    return {
      ...bp,
      available_questions: (await this.pool(bp)).length,
      history,
      ...(await this.prediction(userId, bp)),
    };
  }

  /**
   * A supervision code (phase F) marks the sitting as supervised by an organisation: it must be
   * for this exam, inside the organisation's window, and the learner must be a member.
   */
  private async supervisionFor(
    userId: string,
    blueprintId: string,
    code: string,
    now: Date,
  ) {
    const sup = await this.prisma.examSupervision.findUnique({
      where: { code: code.toUpperCase().replace(/[^A-Z0-9]/g, '') },
    });
    if (!sup || sup.blueprint_id !== blueprintId) {
      throw new BadRequestException(
        'That supervision code is not for this exam',
      );
    }
    if (now < sup.opens_at || now > sup.closes_at) {
      throw new ConflictException('This supervised sitting is not open now');
    }
    const member = await this.prisma.orgMember.findUnique({
      where: { org_id_user_id: { org_id: sup.org_id, user_id: userId } },
    });
    if (!member)
      throw new ForbiddenException(
        'Supervised sittings are for members of the organisation',
      );
    return sup.id;
  }

  async start(
    userId: string,
    blueprintId: string,
    now = new Date(),
    supervisionCode?: string,
  ) {
    await this.expireOverdue(userId, now);
    const bp = await this.prisma.examBlueprint.findFirst({
      where: { id: blueprintId, status: 'published' },
    });
    if (!bp) throw new NotFoundException('Exam not found');
    const supervisionId = supervisionCode
      ? await this.supervisionFor(userId, bp.id, supervisionCode, now)
      : null;
    const open = await this.prisma.examAttempt.findFirst({
      where: { user_id: userId, blueprint_id: bp.id, status: 'in_progress' },
    });
    if (open) {
      if (supervisionId && open.supervision_id !== supervisionId) {
        throw new ConflictException(
          'Finish or hand in your open sitting of this exam first',
        );
      }
      return { id: open.id, resumed: true };
    }

    const seenRows = await this.prisma.examAttempt.findMany({
      where: { user_id: userId, blueprint_id: bp.id },
      select: { question_ids: true },
      orderBy: { started_at: 'desc' },
      take: 5,
    });
    const seen = new Set(seenRows.flatMap((r) => r.question_ids));
    const sections = sectionsOf(bp.sections);
    const ids = drawQuestions(
      await this.pool(bp),
      sections,
      await this.subtrees(sections),
      bp.question_count,
      seen,
    );
    if (ids.length < Math.min(MIN_QUESTIONS, bp.question_count)) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: 'EXAM_NOT_ENOUGH_QUESTIONS',
        message: 'This exam does not have enough questions yet.',
      });
    }
    // Fewer questions than the blueprint: shorten the time in proportion
    const minutes = Math.max(
      5,
      Math.round((bp.duration_min * ids.length) / bp.question_count),
    );
    const a = await this.prisma.examAttempt.create({
      data: {
        user_id: userId,
        blueprint_id: bp.id,
        question_ids: ids,
        supervision_id: supervisionId,
        started_at: now,
        deadline_at: new Date(now.getTime() + minutes * 60_000),
      },
    });
    return { id: a.id, resumed: false };
  }

  private async load(userId: string, id: string): Promise<Attempt> {
    const a = await this.prisma.examAttempt.findFirst({
      where: { id, user_id: userId },
      include: { blueprint: true },
    });
    if (!a) throw new NotFoundException('Exam attempt not found');
    return a;
  }

  /** The sitting as the learner sees it: questions without answers, and what they saved. */
  async view(userId: string, id: string, now = new Date()) {
    let a = await this.load(userId, id);
    if (
      a.status === 'in_progress' &&
      now.getTime() > a.deadline_at.getTime() + GRACE_MS
    ) {
      await this.finish(a, 'expired', now);
      a = await this.load(userId, id);
    }
    if (a.status !== 'in_progress')
      return { id: a.id, status: a.status, finished: true };
    const qs = await this.prisma.bankQuestion.findMany({
      where: { id: { in: a.question_ids } },
      select: { id: true, type: true, stem: true, options: true },
    });
    const byId = new Map(qs.map((q) => [q.id, q]));
    return {
      id: a.id,
      status: a.status,
      finished: false,
      title: a.blueprint.title,
      title_am: a.blueprint.title_am,
      deadline_at: a.deadline_at,
      seconds_left: Math.max(
        0,
        Math.round((a.deadline_at.getTime() - now.getTime()) / 1000),
      ),
      questions: a.question_ids
        .map((qid) => byId.get(qid))
        .filter((q) => q !== undefined),
      answers: answersOf(a.answers),
    };
  }

  async save(
    userId: string,
    id: string,
    answers: Record<string, string>,
    now = new Date(),
  ) {
    const a = await this.load(userId, id);
    if (a.status !== 'in_progress')
      throw new ConflictException('This exam is finished');
    if (now.getTime() > a.deadline_at.getTime() + GRACE_MS) {
      await this.finish(a, 'expired', now);
      throw new ConflictException('Time is up');
    }
    const allowed = new Set(a.question_ids);
    const merged = answersOf(a.answers);
    for (const [qid, v] of Object.entries(answers)) {
      if (!allowed.has(qid))
        throw new BadRequestException('That question is not in this exam');
      if (v === '') delete merged[qid];
      else merged[qid] = String(v).slice(0, 500);
    }
    await this.prisma.examAttempt.update({
      where: { id: a.id },
      data: { answers: merged },
    });
    return { saved: Object.keys(merged).length };
  }

  async submit(
    userId: string,
    id: string,
    answers: Record<string, string> = {},
    now = new Date(),
  ) {
    let a = await this.load(userId, id);
    if (a.status === 'in_progress') {
      const late = now.getTime() > a.deadline_at.getTime() + GRACE_MS;
      if (!late && Object.keys(answers).length) {
        await this.save(userId, id, answers, now);
        a = await this.load(userId, id);
      }
      await this.finish(a, late ? 'expired' : 'submitted', now);
    }
    return this.result(userId, id);
  }

  /** Grades a sitting, records the answers as mastery evidence, and closes it. */
  private async finish(a: Attempt, status: 'submitted' | 'expired', now: Date) {
    const qs = await this.prisma.bankQuestion.findMany({
      where: { id: { in: a.question_ids } },
      select: {
        id: true,
        type: true,
        correct: true,
        accepted_answers: true,
        options: true,
        skill_id: true,
        explanation: true,
      },
    });
    const answers = answersOf(a.answers);
    const sections = sectionsOf(a.blueprint.sections);
    const trees = await this.subtrees(sections);
    const bySkill = new Map<string, { correct: number; total: number }>();
    let correct = 0;
    const evidence: AnswerEvidence[] = [];
    // In the order of the sitting, so the mastery model sees answers as they were given
    const order = new Map(a.question_ids.map((id, i) => [id, i]));
    qs.sort((x, y) => (order.get(x.id) ?? 0) - (order.get(y.id) ?? 0));
    for (const q of qs) {
      const given = answers[q.id] ?? '';
      const ok =
        given.trim() !== '' &&
        isAnswerCorrect(
          {
            type: q.type,
            correct: q.correct,
            accepted: q.accepted_answers,
            points: 1,
            explanation: q.explanation,
          },
          given,
        );
      if (ok) correct++;
      // Count it under the section that holds its skill, or its own skill
      const section = sections.find(
        (s) => q.skill_id && trees.get(s.skill_id)?.has(q.skill_id),
      );
      const key = section?.skill_id ?? q.skill_id ?? 'other';
      const row = bySkill.get(key) ?? { correct: 0, total: 0 };
      row.total++;
      if (ok) row.correct++;
      bySkill.set(key, row);
      if (q.skill_id && given.trim() !== '') {
        evidence.push({
          item_ref: `bank:${q.id}`,
          skill_ids: [q.skill_id],
          correct: ok,
          type: q.type,
          option_count: q.options.length,
          at: now,
        });
      }
    }
    const total = a.question_ids.length;
    const updated = await this.prisma.examAttempt.updateMany({
      where: { id: a.id, status: 'in_progress' },
      data: {
        status,
        submitted_at: now,
        correct,
        total,
        percent: total ? Math.round((correct / total) * 1000) / 10 : 0,
        by_skill: [...bySkill.entries()].map(([skill_id, r]) => ({
          skill_id,
          ...r,
        })),
      },
    });
    // Only the request that closed it records the evidence
    if (updated.count === 1 && evidence.length) {
      await this.mastery.recordAnswers(a.user_id, 'exam', evidence);
    }
  }

  async result(userId: string, id: string) {
    const a = await this.load(userId, id);
    if (a.status === 'in_progress')
      throw new ConflictException('This exam is still open');
    const qs = await this.prisma.bankQuestion.findMany({
      where: { id: { in: a.question_ids } },
      select: {
        id: true,
        type: true,
        stem: true,
        options: true,
        correct: true,
        accepted_answers: true,
        explanation: true,
        skill_id: true,
      },
    });
    const byId = new Map(qs.map((q) => [q.id, q]));
    const answers = answersOf(a.answers);
    const all = await this.skills.all();
    const names = new Map(
      all.map((s) => [s.id, { name: s.name, name_am: s.name_am }]),
    );
    return {
      id: a.id,
      status: a.status,
      blueprint: {
        id: a.blueprint.id,
        slug: a.blueprint.slug,
        title: a.blueprint.title,
        title_am: a.blueprint.title_am,
        pass_percent: a.blueprint.pass_percent,
      },
      started_at: a.started_at,
      submitted_at: a.submitted_at,
      correct: a.correct,
      total: a.total,
      percent: a.percent,
      by_skill: (
        (a.by_skill as
          { skill_id: string; correct: number; total: number }[] | null) ?? []
      ).map((r) => ({
        ...r,
        ...(names.get(r.skill_id) ?? { name: null, name_am: null }),
      })),
      questions: a.question_ids
        .map((qid) => byId.get(qid))
        .filter((q) => q !== undefined)
        .map((q) => ({
          id: q.id,
          type: q.type,
          stem: q.stem,
          options: q.options,
          correct: q.correct,
          explanation: q.explanation,
          answer: answers[q.id] ?? null,
          is_correct:
            !!answers[q.id] &&
            isAnswerCorrect(
              {
                type: q.type,
                correct: q.correct,
                accepted: q.accepted_answers,
                points: 1,
                explanation: q.explanation,
              },
              answers[q.id],
            ),
        })),
      ...(await this.prediction(userId, a.blueprint)),
    };
  }

  history(userId: string) {
    return this.prisma.examAttempt.findMany({
      where: { user_id: userId },
      orderBy: { started_at: 'desc' },
      take: 50,
      select: {
        id: true,
        status: true,
        percent: true,
        correct: true,
        total: true,
        started_at: true,
        submitted_at: true,
        blueprint: { select: { slug: true, title: true, title_am: true } },
      },
    });
  }

  /** Closes this learner's sittings whose time ran out. */
  private async expireOverdue(userId: string, now = new Date()) {
    const overdue = await this.prisma.examAttempt.findMany({
      where: {
        user_id: userId,
        status: 'in_progress',
        deadline_at: { lt: new Date(now.getTime() - GRACE_MS) },
      },
      include: { blueprint: true },
    });
    for (const a of overdue) await this.finish(a, 'expired', now);
  }

  // ── Schools and tutors ────────────────────────────────────────────────────

  /** Mock results of an organisation's members, for its owners and admins. */
  async orgResults(userId: string, orgId: string) {
    const me = await this.prisma.orgMember.findUnique({
      where: { org_id_user_id: { org_id: orgId, user_id: userId } },
      select: { role: true },
    });
    if (!me || (me.role !== 'owner' && me.role !== 'admin')) {
      throw new ForbiddenException(
        'Only the organisation’s admins can see results',
      );
    }
    const members = await this.prisma.orgMember.findMany({
      where: { org_id: orgId },
      select: { user_id: true },
    });
    const ids = members.map((m) => m.user_id);
    const [users, attempts] = await Promise.all([
      this.prisma.user.findMany({
        where: { id: { in: ids } },
        select: { id: true, first_name: true, last_name: true },
      }),
      this.prisma.examAttempt.findMany({
        where: {
          user_id: { in: ids },
          status: { in: ['submitted', 'expired'] },
        },
        orderBy: { submitted_at: 'desc' },
        take: 500,
        select: {
          user_id: true,
          percent: true,
          submitted_at: true,
          blueprint: { select: { slug: true, title: true } },
        },
      }),
    ]);
    const names = new Map(
      users.map((u) => [
        u.id,
        [u.first_name, u.last_name].filter(Boolean).join(' '),
      ]),
    );
    const blueprints = [
      ...new Map<string, string>(
        attempts.map((a) => [a.blueprint.slug, a.blueprint.title]),
      ).entries(),
    ];
    return {
      blueprints: blueprints.map(([slug, title]) => ({ slug, title })),
      learners: ids.map((id) => {
        const mine = attempts.filter((a) => a.user_id === id);
        const best: Record<string, number> = {};
        const last: Record<string, number> = {};
        for (const a of mine) {
          const s = a.blueprint.slug;
          if (last[s] === undefined) last[s] = a.percent!;
          best[s] = Math.max(best[s] ?? 0, a.percent!);
        }
        return {
          user_id: id,
          name: names.get(id) || null,
          mocks: mine.length,
          best,
          last,
        };
      }),
    };
  }

  // ── Admin ─────────────────────────────────────────────────────────────────

  adminList() {
    return this.prisma.examBlueprint.findMany({
      orderBy: [{ status: 'asc' }, { stream: 'asc' }, { subject: 'asc' }],
      include: { _count: { select: { attempts: true } } },
    });
  }

  /** Adds or updates blueprints by slug. Section skills may be given by id or slug. */
  async upsert(rows: BlueprintInput[]) {
    const all = await this.skills.all();
    const bySlug = new Map(all.map((s) => [s.slug, s.id]));
    const byId = new Set(all.map((s) => s.id));
    let created = 0;
    let updated = 0;
    for (const r of rows) {
      const sections: Section[] = (r.sections ?? []).map((s) => {
        const id = s.skill_slug ? bySlug.get(s.skill_slug) : s.skill_id;
        if (!id || !byId.has(id)) {
          throw new BadRequestException(
            `Unknown skill in ${r.slug}: ${s.skill_slug ?? s.skill_id ?? '(none)'}`,
          );
        }
        return { skill_id: id, count: s.count };
      });
      if (sections.reduce((n, s) => n + s.count, 0) > r.question_count) {
        throw new BadRequestException(
          `${r.slug}: sections ask for more questions than question_count`,
        );
      }
      const data = {
        title: r.title,
        title_am: r.title_am ?? null,
        stream: r.stream,
        subject: r.subject,
        grade: r.grade ?? 12,
        duration_min: r.duration_min,
        question_count: r.question_count,
        sections: sections as unknown as Prisma.InputJsonValue,
        pass_percent: r.pass_percent ?? 50,
        status: r.status ?? 'draft',
        format_note: r.format_note ?? null,
      };
      const existing = await this.prisma.examBlueprint.findUnique({
        where: { slug: r.slug },
      });
      if (existing) {
        await this.prisma.examBlueprint.update({
          where: { slug: r.slug },
          data,
        });
        updated++;
      } else {
        await this.prisma.examBlueprint.create({
          data: { slug: r.slug, ...data },
        });
        created++;
      }
    }
    return { created, updated };
  }

  async setStatus(id: string, status: string) {
    const r = await this.prisma.examBlueprint.updateMany({
      where: { id },
      data: { status },
    });
    if (r.count === 0) throw new NotFoundException('Exam not found');
    return { id, status };
  }
}
