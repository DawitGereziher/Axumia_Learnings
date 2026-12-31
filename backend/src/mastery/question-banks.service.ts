import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { QUESTION_TYPES, TRUE_FALSE_OPTIONS } from '../quiz/grading';

export interface BankQuestionInput {
  skill_id?: string | null;
  type: string;
  stem: string;
  options?: string[];
  correct: string;
  accepted_answers?: string[];
  explanation?: string | null;
  difficulty?: number;
  status?: string;
  position?: number;
}

export interface BankInput {
  title: string;
  description?: string | null;
  subject?: string | null;
  grade?: number | null;
  language?: string;
  purpose?: string;
  status?: string;
  course_id?: string | null;
  source?: string | null;
}

type Actor = { id: string; role: string };

/** Question banks for practice, placement and (phase C) mock exams. */
@Injectable()
export class QuestionBanksService {
  constructor(private readonly prisma: PrismaService) {}

  /** Checks a question the same way the quiz editor does, so practice grades like quizzes. */
  normalise(
    q: BankQuestionInput,
  ): Prisma.BankQuestionUncheckedCreateWithoutBankInput {
    if (!(QUESTION_TYPES as readonly string[]).includes(q.type)) {
      throw new BadRequestException(`Unknown question type: ${q.type}`);
    }
    const stem = q.stem?.trim();
    if (!stem) throw new BadRequestException('A question needs its text');
    let options = (q.options ?? []).map((o) => o.trim());
    let correct = String(q.correct ?? '').trim();
    if (q.type === 'true_false') {
      options = TRUE_FALSE_OPTIONS;
      if (!['0', '1'].includes(correct)) {
        throw new BadRequestException(
          'A true/false answer is "0" (true) or "1" (false)',
        );
      }
    } else if (q.type === 'multiple_choice') {
      if (options.length < 2 || options.some((o) => !o)) {
        throw new BadRequestException(
          'A multiple choice question needs at least two options',
        );
      }
      const i = Number(correct);
      if (!/^\d+$/.test(correct) || i >= options.length) {
        throw new BadRequestException(
          'The correct answer must be one of the options',
        );
      }
    } else if (q.type === 'multiple_select') {
      if (options.length < 2 || options.some((o) => !o)) {
        throw new BadRequestException(
          'A choose-all question needs at least two options',
        );
      }
      const picked = correct.split(',').map((s) => s.trim());
      if (
        picked.length === 0 ||
        picked.some((s) => !/^\d+$/.test(s) || Number(s) >= options.length)
      ) {
        throw new BadRequestException(
          'Every correct choice must be one of the options',
        );
      }
      correct = [...new Set(picked.map(Number))]
        .sort((a, b) => a - b)
        .join(',');
    } else {
      options = [];
      if (!correct)
        throw new BadRequestException(
          'A typed answer needs its accepted answer',
        );
    }
    const difficulty = q.difficulty ?? 0;
    if (!Number.isFinite(difficulty) || difficulty < -4 || difficulty > 4) {
      throw new BadRequestException(
        'Difficulty runs from -4 (easy) to 4 (hard)',
      );
    }
    const status = q.status ?? 'published';
    if (!['draft', 'published', 'retired'].includes(status)) {
      throw new BadRequestException('Unknown question status');
    }
    return {
      skill_id: q.skill_id ?? null,
      type: q.type,
      stem,
      options,
      correct,
      accepted_answers: (q.accepted_answers ?? [])
        .map((a) => a.trim())
        .filter(Boolean),
      explanation: q.explanation?.trim() || null,
      difficulty,
      status,
      position: q.position ?? 0,
    };
  }

  private async assertMayOwnCourseBank(
    courseId: string | null | undefined,
    actor: Actor,
  ) {
    if (!courseId) {
      if (actor.role !== 'admin') {
        throw new ForbiddenException(
          'Only staff can publish a bank for everyone',
        );
      }
      return;
    }
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { instructor: { select: { user_id: true } } },
    });
    if (!course) throw new NotFoundException('Course not found');
    if (actor.role !== 'admin' && course.instructor?.user_id !== actor.id) {
      throw new ForbiddenException(
        'Only the course instructor can add a bank to it',
      );
    }
  }

  private async loadForEdit(bankId: string, actor: Actor) {
    const bank = await this.prisma.questionBank.findUnique({
      where: { id: bankId },
    });
    if (!bank) throw new NotFoundException('Question bank not found');
    if (actor.role === 'admin' || bank.owner_user_id === actor.id) return bank;
    if (bank.course_id) {
      await this.assertMayOwnCourseBank(bank.course_id, actor);
      return bank;
    }
    throw new ForbiddenException('You cannot change this bank');
  }

  private checkBank(dto: Partial<BankInput>) {
    if (dto.purpose && !['practice', 'exam'].includes(dto.purpose)) {
      throw new BadRequestException('A bank is for practice or for exams');
    }
    if (
      dto.status &&
      !['draft', 'published', 'archived'].includes(dto.status)
    ) {
      throw new BadRequestException('Unknown bank status');
    }
  }

  async listMine(actor: Actor) {
    return this.prisma.questionBank.findMany({
      where:
        actor.role === 'admin'
          ? {}
          : {
              OR: [
                { owner_user_id: actor.id },
                { course_id: { in: await this.myCourseIds(actor.id) } },
              ],
            },
      orderBy: { updated_at: 'desc' },
      include: { _count: { select: { questions: true } } },
    });
  }

  private async myCourseIds(userId: string): Promise<string[]> {
    const rows = await this.prisma.course.findMany({
      where: { instructor: { user_id: userId } },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  async create(dto: BankInput, actor: Actor) {
    this.checkBank(dto);
    await this.assertMayOwnCourseBank(dto.course_id, actor);
    return this.prisma.questionBank.create({
      data: {
        title: dto.title.trim(),
        description: dto.description ?? null,
        subject: dto.subject ?? null,
        grade: dto.grade ?? null,
        language: dto.language ?? 'en',
        purpose: dto.purpose ?? 'practice',
        status: dto.status ?? 'draft',
        course_id: dto.course_id ?? null,
        source: dto.source ?? null,
        owner_user_id: actor.id,
      },
    });
  }

  async update(bankId: string, dto: Partial<BankInput>, actor: Actor) {
    await this.loadForEdit(bankId, actor);
    this.checkBank(dto);
    if (dto.course_id !== undefined)
      await this.assertMayOwnCourseBank(dto.course_id, actor);
    return this.prisma.questionBank.update({
      where: { id: bankId },
      data: {
        title: dto.title?.trim(),
        description: dto.description,
        subject: dto.subject,
        grade: dto.grade,
        language: dto.language,
        purpose: dto.purpose,
        status: dto.status,
        course_id: dto.course_id,
        source: dto.source,
      },
    });
  }

  async get(bankId: string, actor: Actor) {
    const bank = await this.loadForEdit(bankId, actor);
    const questions = await this.prisma.bankQuestion.findMany({
      where: { bank_id: bankId },
      orderBy: [{ position: 'asc' }, { created_at: 'asc' }],
    });
    return { ...bank, questions };
  }

  async addQuestion(bankId: string, input: BankQuestionInput, actor: Actor) {
    await this.loadForEdit(bankId, actor);
    const data = this.normalise(input);
    await this.assertSkill(data.skill_id);
    return this.prisma.bankQuestion.create({
      data: { ...data, bank_id: bankId },
    });
  }

  async updateQuestion(
    questionId: string,
    input: Partial<BankQuestionInput>,
    actor: Actor,
  ) {
    const existing = await this.prisma.bankQuestion.findUnique({
      where: { id: questionId },
    });
    if (!existing) throw new NotFoundException('Question not found');
    await this.loadForEdit(existing.bank_id, actor);
    const data = this.normalise({
      skill_id: existing.skill_id,
      type: existing.type,
      stem: existing.stem,
      options: existing.options,
      correct: existing.correct,
      accepted_answers: existing.accepted_answers,
      explanation: existing.explanation,
      difficulty: existing.difficulty,
      status: existing.status,
      position: existing.position,
      ...input,
    });
    await this.assertSkill(data.skill_id);
    return this.prisma.bankQuestion.update({ where: { id: questionId }, data });
  }

  /** Retires a question that learners have answered (the record stays), deletes it otherwise. */
  async removeQuestion(questionId: string, actor: Actor) {
    const existing = await this.prisma.bankQuestion.findUnique({
      where: { id: questionId },
    });
    if (!existing) throw new NotFoundException('Question not found');
    await this.loadForEdit(existing.bank_id, actor);
    const answered = await this.prisma.practiceAnswer.count({
      where: { item_ref: `bank:${questionId}` },
    });
    if (answered > 0) {
      await this.prisma.bankQuestion.update({
        where: { id: questionId },
        data: { status: 'retired' },
      });
      return { deleted: false, retired: true };
    }
    await this.prisma.bankQuestion.delete({ where: { id: questionId } });
    return { deleted: true, retired: false };
  }

  async importQuestions(
    bankId: string,
    rows: BankQuestionInput[],
    actor: Actor,
  ) {
    await this.loadForEdit(bankId, actor);
    const data = rows.map((r, i) => {
      try {
        return { ...this.normalise(r), bank_id: bankId };
      } catch (err) {
        throw new BadRequestException(
          `Question ${i + 1}: ${(err as Error).message}`,
        );
      }
    });
    for (const d of data) await this.assertSkill(d.skill_id);
    const res = await this.prisma.bankQuestion.createMany({ data });
    return { created: res.count };
  }

  private async assertSkill(skillId: string | null | undefined) {
    if (!skillId) return;
    const s = await this.prisma.skill.findUnique({ where: { id: skillId } });
    if (!s) throw new BadRequestException('Unknown skill');
  }
}
