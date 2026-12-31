import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { isMinor } from '../leaderboard/scoring';
import { plainCueText } from '../text-tracks/text-track';
import {
  AiMessage,
  AiProvider,
  AiRequest,
  AiResult,
  chooseProvider,
  ProviderChoice,
} from './ai-provider';
import {
  crisisReply,
  detectLocale,
  redactPii,
  refusalReply,
  screenInput,
  titleFrom,
} from './guardrails';
import { chunk, Passage, rank } from './retrieval';
import { tutorSystem } from './prompts';

const HISTORY_TURNS = 6;
const COURSE_CACHE_MS = 5 * 60_000;
/** A quiz started this recently and still open puts the tutor in hint-only mode. */
const OPEN_QUIZ_WINDOW_MS = 3 * 3_600_000;

/** Today's date in Addis Ababa (UTC+3), YYYY-MM-DD. */
export function usageDay(now = new Date()): string {
  return new Date(now.getTime() + 3 * 3_600_000).toISOString().slice(0, 10);
}

export interface Limits {
  messagesPerLearner: number;
  tokensPerLearner: number;
  dailyTokenBudget: number;
  copilotPerInstructor: number;
}

/**
 * The tutor (phase B, docs/AI_TUTOR.md): answers a learner's questions from their course's own
 * text, inside daily limits, with guardrails before and after the AI provider.
 */
@Injectable()
export class TutorService {
  private readonly log = new Logger(TutorService.name);
  private readonly choice: ProviderChoice;
  readonly limits: Limits;
  private readonly cache = new Map<
    string,
    { at: number; title: string; passages: Passage[] }
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {
    this.choice = chooseProvider(config);
    const n = (k: string, d: number) => {
      const v = Number(config.get(k));
      return Number.isFinite(v) && v >= 0 ? v : d;
    };
    this.limits = {
      messagesPerLearner: n('AI_DAILY_MESSAGES_PER_LEARNER', 30),
      tokensPerLearner: n('AI_DAILY_TOKENS_PER_LEARNER', 60_000),
      dailyTokenBudget: n('AI_DAILY_TOKEN_BUDGET', 2_000_000),
      copilotPerInstructor: n('AI_DAILY_COPILOT_PER_INSTRUCTOR', 40),
    };
  }

  get enabled(): boolean {
    return this.config.get<string>('AI_TUTOR_ENABLED') !== 'false';
  }

  get provider(): AiProvider {
    return this.choice.provider;
  }

  private get minorsAllowed(): boolean {
    return this.config.get<string>('AI_MINORS_ENABLED') === 'true';
  }

  // ── Limits and usage ──────────────────────────────────────────────────────

  async usedToday(userId: string, purpose: 'tutor' | 'copilot' | 'grading') {
    const row = await this.prisma.aiUsage.findUnique({
      where: {
        day_user_id_purpose: { day: usageDay(), user_id: userId, purpose },
      },
    });
    return {
      requests: row?.requests ?? 0,
      tokens: (row?.input_tokens ?? 0) + (row?.output_tokens ?? 0),
    };
  }

  private async budgetLeft(): Promise<number> {
    const sum = await this.prisma.aiUsage.aggregate({
      where: { day: usageDay() },
      _sum: { input_tokens: true, output_tokens: true },
    });
    return (
      this.limits.dailyTokenBudget -
      (sum._sum.input_tokens ?? 0) -
      (sum._sum.output_tokens ?? 0)
    );
  }

  /** Throws 429 with a code the web app can explain, when a limit is reached. */
  async assertWithinLimits(
    userId: string,
    purpose: 'tutor' | 'copilot' | 'grading',
  ) {
    if ((await this.budgetLeft()) <= 0) {
      throw new HttpException(
        {
          statusCode: 429,
          code: 'AI_BUDGET_REACHED',
          message:
            'The tutor has reached today’s limit for everyone. Try again tomorrow.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const used = await this.usedToday(userId, purpose);
    const cap =
      purpose === 'tutor'
        ? this.limits.messagesPerLearner
        : this.limits.copilotPerInstructor;
    if (
      used.requests >= cap ||
      (purpose === 'tutor' && used.tokens >= this.limits.tokensPerLearner)
    ) {
      throw new HttpException(
        {
          statusCode: 429,
          code: 'AI_DAILY_LIMIT',
          message: 'You have used today’s questions. More tomorrow.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  async record(
    userId: string,
    purpose: 'tutor' | 'copilot' | 'grading',
    r: Pick<AiResult, 'inputTokens' | 'outputTokens'>,
  ) {
    const day = usageDay();
    await this.prisma.aiUsage.upsert({
      where: { day_user_id_purpose: { day, user_id: userId, purpose } },
      create: {
        day,
        user_id: userId,
        purpose,
        requests: 1,
        input_tokens: r.inputTokens,
        output_tokens: r.outputTokens,
      },
      update: {
        requests: { increment: 1 },
        input_tokens: { increment: r.inputTokens },
        output_tokens: { increment: r.outputTokens },
      },
    });
  }

  /** Runs one AI request with limits and usage accounting (used by the co-pilot too). */
  async run(
    userId: string,
    purpose: 'tutor' | 'copilot' | 'grading',
    req: AiRequest,
  ): Promise<AiResult> {
    await this.assertWithinLimits(userId, purpose);
    const clean: AiRequest = {
      ...req,
      system: redactPii(req.system),
      messages: req.messages.map((m) => ({
        ...m,
        content: redactPii(m.content),
      })),
    };
    const res = await this.provider.complete(clean);
    await this.record(userId, purpose, res);
    return res;
  }

  // ── Learner side ──────────────────────────────────────────────────────────

  async status(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { age_status: true },
    });
    const used = await this.usedToday(userId, 'tutor');
    return {
      enabled: this.enabled,
      live: this.provider.live,
      held_back: this.choice.held_back,
      minor_blocked: isMinor(user?.age_status) && !this.minorsAllowed,
      messages_left: Math.max(
        0,
        this.limits.messagesPerLearner - used.requests,
      ),
      messages_per_day: this.limits.messagesPerLearner,
    };
  }

  private async assertEnrolled(userId: string, courseId: string) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: {
        id: true,
        title: true,
        instructor: { select: { user_id: true } },
      },
    });
    if (!course) throw new NotFoundException('Course not found');
    if (course.instructor.user_id === userId) return course;
    const purchase = await this.prisma.coursePurchase.findFirst({
      where: { user_id: userId, course_id: courseId, access_revoked_at: null },
      select: { id: true },
    });
    if (!purchase)
      throw new ForbiddenException('Enrol in this course to use the tutor');
    return course;
  }

  /** The course's text, split into passages: lesson titles, descriptions, transcripts and captions. */
  async coursePassages(
    courseId: string,
  ): Promise<{ title: string; passages: Passage[] }> {
    const hit = this.cache.get(courseId);
    if (hit && Date.now() - hit.at < COURSE_CACHE_MS) return hit;
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: {
        title: true,
        description: true,
        lessons: {
          where: { is_published: true },
          orderBy: { position: 'asc' },
          select: {
            id: true,
            title: true,
            description: true,
            textTracks: {
              where: { kind: { in: ['transcript', 'captions', 'subtitles'] } },
              select: { kind: true, body: true },
            },
          },
        },
      },
    });
    if (!course) throw new NotFoundException('Course not found');
    const passages: Passage[] = [];
    for (const l of course.lessons) {
      const parts = [l.description ?? ''];
      const transcript = l.textTracks.find((t) => t.kind === 'transcript');
      const captions = l.textTracks.find((t) => t.kind !== 'transcript');
      if (transcript) parts.push(transcript.body);
      else if (captions) parts.push(vttText(captions.body));
      for (const text of chunk(parts.join('\n'))) {
        passages.push({ lesson_id: l.id, lesson_title: l.title, text });
      }
    }
    const out = { at: Date.now(), title: course.title, passages };
    this.cache.set(courseId, out);
    return out;
  }

  private async quizOpen(userId: string, courseId: string): Promise<boolean> {
    const open = await this.prisma.quizAttempt.findFirst({
      where: {
        user_id: userId,
        status: 'in_progress',
        started_at: { gte: new Date(Date.now() - OPEN_QUIZ_WINDOW_MS) },
        quiz: { lesson: { course_id: courseId } },
      },
      select: { id: true },
    });
    return !!open;
  }

  async ask(
    userId: string,
    dto: {
      course_id: string;
      lesson_id?: string;
      conversation_id?: string;
      message: string;
    },
  ) {
    if (!this.enabled) {
      throw new HttpException(
        {
          statusCode: 503,
          code: 'AI_OFF',
          message: 'The tutor is switched off.',
        },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    const course = await this.assertEnrolled(userId, dto.course_id);
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { age_status: true },
    });
    const minor = isMinor(user?.age_status);
    if (minor && !this.minorsAllowed) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'TUTOR_MINOR_BLOCKED',
        message: 'The tutor is not open to learners under 18 yet.',
      });
    }
    const message = dto.message.trim();
    const locale = detectLocale(message);
    const screen = screenInput(message);
    // Check limits before anything is saved, so a refused question leaves nothing behind
    if (screen.kind === 'ok' || screen.kind === 'answer_request') {
      await this.assertWithinLimits(userId, 'tutor');
    }

    let conv = dto.conversation_id
      ? await this.prisma.tutorConversation.findFirst({
          where: { id: dto.conversation_id, user_id: userId },
        })
      : null;
    if (dto.conversation_id && !conv)
      throw new NotFoundException('Conversation not found');
    if (conv && conv.course_id !== dto.course_id) {
      throw new ForbiddenException('That conversation is about another course');
    }
    if (!conv) {
      conv = await this.prisma.tutorConversation.create({
        data: {
          user_id: userId,
          course_id: dto.course_id,
          lesson_id: dto.lesson_id ?? null,
          title: titleFrom(message),
          locale,
        },
      });
    }

    const history = await this.prisma.tutorMessage.findMany({
      where: { conversation_id: conv.id, safety: { in: ['ok', 'hint_only'] } },
      orderBy: { created_at: 'desc' },
      take: HISTORY_TURNS * 2,
      select: { role: true, content: true },
    });

    let reply: string;
    let safety: string;
    let sources: { lesson_id: string; title: string }[] = [];
    let usage = { inputTokens: 0, outputTokens: 0 };

    if (screen.kind === 'crisis') {
      reply = crisisReply(locale);
      safety = 'crisis';
      this.log.warn(
        `Crisis words in a tutor message (conversation ${conv.id})`,
      );
    } else if (screen.kind === 'refused') {
      reply = refusalReply(screen.reason, locale);
      safety = 'refused';
    } else {
      const hintOnly =
        screen.kind === 'answer_request' ||
        (await this.quizOpen(userId, dto.course_id));
      const { passages: all } = await this.coursePassages(dto.course_id);
      // Prefer the lesson the learner is on when it matches as well as anything else
      const query = `${message} ${history.find((h) => h.role === 'user')?.content ?? ''}`;
      const passages = rank(query, all, 4).sort(
        (a, b) =>
          b.score +
          (b.lesson_id === dto.lesson_id ? 0.5 : 0) -
          (a.score + (a.lesson_id === dto.lesson_id ? 0.5 : 0)),
      );
      const messages: AiMessage[] = [
        ...history.reverse().map((h) => ({
          role: h.role as AiMessage['role'],
          content: h.content,
        })),
        { role: 'user', content: message },
      ];
      const res = await this.run(userId, 'tutor', {
        purpose: 'tutor',
        system: tutorSystem({
          courseTitle: course.title,
          passages,
          locale,
          hintOnly,
          minor,
        }),
        messages,
        maxTokens: 600,
        hints: { passages, hintOnly, locale },
      });
      reply = redactPii(res.text.trim()) || refusalReply('unsafe', locale);
      safety = hintOnly ? 'hint_only' : 'ok';
      usage = res;
      const seen = new Set<string>();
      sources = passages
        .filter((p) => !seen.has(p.lesson_id) && seen.add(p.lesson_id))
        .map((p) => ({ lesson_id: p.lesson_id, title: p.lesson_title }));
    }

    const [, answer] = await this.prisma.$transaction([
      this.prisma.tutorMessage.create({
        data: {
          conversation_id: conv.id,
          role: 'user',
          content: redactPii(message),
          safety,
        },
      }),
      this.prisma.tutorMessage.create({
        data: {
          conversation_id: conv.id,
          role: 'assistant',
          content: reply,
          safety,
          sources,
          input_tokens: usage.inputTokens,
          output_tokens: usage.outputTokens,
        },
      }),
      this.prisma.tutorConversation.update({
        where: { id: conv.id },
        data: { updated_at: new Date() },
      }),
    ]);
    const left = await this.usedToday(userId, 'tutor');
    return {
      conversation_id: conv.id,
      message: {
        id: answer.id,
        role: 'assistant',
        content: reply,
        safety,
        sources,
        created_at: answer.created_at,
      },
      messages_left: Math.max(
        0,
        this.limits.messagesPerLearner - left.requests,
      ),
    };
  }

  conversations(userId: string, courseId?: string) {
    return this.prisma.tutorConversation.findMany({
      where: { user_id: userId, ...(courseId ? { course_id: courseId } : {}) },
      orderBy: { updated_at: 'desc' },
      take: 50,
      select: {
        id: true,
        course_id: true,
        lesson_id: true,
        title: true,
        updated_at: true,
      },
    });
  }

  async conversation(userId: string, id: string) {
    const conv = await this.prisma.tutorConversation.findFirst({
      where: { id, user_id: userId },
      include: {
        messages: {
          orderBy: { created_at: 'asc' },
          select: {
            id: true,
            role: true,
            content: true,
            sources: true,
            safety: true,
            helpful: true,
            created_at: true,
          },
        },
      },
    });
    if (!conv) throw new NotFoundException('Conversation not found');
    return conv;
  }

  async remove(userId: string, id: string) {
    const r = await this.prisma.tutorConversation.deleteMany({
      where: { id, user_id: userId },
    });
    if (r.count === 0) throw new NotFoundException('Conversation not found');
    return { deleted: true };
  }

  async feedback(
    userId: string,
    messageId: string,
    dto: { helpful?: boolean; report?: string },
  ) {
    const msg = await this.prisma.tutorMessage.findFirst({
      where: {
        id: messageId,
        role: 'assistant',
        conversation: { user_id: userId },
      },
      select: { id: true },
    });
    if (!msg) throw new NotFoundException('Message not found');
    return this.prisma.tutorMessage.update({
      where: { id: messageId },
      data: {
        helpful: dto.helpful ?? undefined,
        ...(dto.report
          ? {
              report_reason: dto.report.slice(0, 500),
              reported_at: new Date(),
              report_resolved_at: null,
            }
          : {}),
      },
      select: { id: true, helpful: true, reported_at: true },
    });
  }

  // ── Admin ─────────────────────────────────────────────────────────────────

  async usage(days = 30) {
    const since = usageDay(new Date(Date.now() - (days - 1) * 86_400_000));
    const rows = await this.prisma.aiUsage.groupBy({
      by: ['day', 'purpose'],
      where: { day: { gte: since } },
      _sum: { requests: true, input_tokens: true, output_tokens: true },
      _count: { user_id: true },
      orderBy: { day: 'asc' },
    });
    const helpful = await this.prisma.tutorMessage.groupBy({
      by: ['helpful'],
      where: {
        role: 'assistant',
        created_at: { gte: new Date(`${since}T00:00:00+03:00`) },
        helpful: { not: null },
      },
      _count: { _all: true },
    });
    return {
      provider: this.provider.name,
      live: this.provider.live,
      held_back: this.choice.held_back,
      limits: this.limits,
      budget_left_today: await this.budgetLeft(),
      days: rows.map((r) => ({
        day: r.day,
        purpose: r.purpose,
        people: r._count.user_id,
        requests: r._sum.requests ?? 0,
        input_tokens: r._sum.input_tokens ?? 0,
        output_tokens: r._sum.output_tokens ?? 0,
      })),
      ratings: {
        helpful: helpful.find((h) => h.helpful === true)?._count._all ?? 0,
        not_helpful: helpful.find((h) => h.helpful === false)?._count._all ?? 0,
      },
    };
  }

  reports(open = true) {
    return this.prisma.tutorMessage.findMany({
      where: {
        reported_at: { not: null },
        ...(open ? { report_resolved_at: null } : {}),
      },
      orderBy: { reported_at: 'desc' },
      take: 100,
      select: {
        id: true,
        content: true,
        report_reason: true,
        reported_at: true,
        report_resolved_at: true,
        safety: true,
        conversation: { select: { id: true, course_id: true, title: true } },
      },
    });
  }

  async resolveReport(id: string) {
    const r = await this.prisma.tutorMessage.updateMany({
      where: { id, reported_at: { not: null } },
      data: { report_resolved_at: new Date() },
    });
    if (r.count === 0) throw new NotFoundException('Report not found');
    return { resolved: true };
  }
}

/** Caption text without timings, for the tutor's sources. */
export function vttText(vtt: string): string {
  return vtt
    .split(/\r?\n/)
    .filter(
      (l) =>
        l.trim() &&
        !l.startsWith('WEBVTT') &&
        !l.includes('-->') &&
        !/^\d+$/.test(l.trim()) &&
        !/^(NOTE|STYLE|REGION)\b/.test(l),
    )
    .map((l) => plainCueText(l))
    .join(' ');
}
