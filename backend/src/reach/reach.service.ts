import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PracticeService } from '../mastery/practice.service';
import { TelegramClient } from './telegram.client';
import {
  OPTION_LETTERS,
  hashCode,
  localHour,
  maskPhone,
  normaliseEthiopianMobile,
  optionFromReply,
  questionText,
  sameHash,
  sixDigitCode,
  startOfLocalDay,
} from './reach-rules';

export type Channel = 'telegram' | 'sms';

const CODE_TTL_MS = 10 * 60_000;
const LINK_TTL_MS = 15 * 60_000;
const MAX_CODE_ATTEMPTS = 5;

export interface ChannelQuestion {
  prompt_id: string;
  text: string;
  type: string;
  options: string[];
}

export interface ChannelFeedback {
  text: string;
  next: ChannelQuestion | null;
}

/** Data saver, reminders and practice over Telegram and SMS (phase D, docs/REACH.md). */
@Injectable()
export class ReachService {
  private readonly logger = new Logger(ReachService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly notifications: NotificationsService,
    private readonly practice: PracticeService,
    private readonly telegram: TelegramClient,
  ) {}

  private get pepper(): string {
    return this.config.get<string>('JWT_SECRET') ?? 'axumia-dev-pepper';
  }

  private get smsEnabled(): boolean {
    return this.config.get<string>('SMS_REMINDERS_ENABLED') === 'true';
  }

  /** Most SMS the platform sends for reminders and questions in one day (cost control). */
  private get smsDailyLimit(): number {
    const n = Number(this.config.get('SMS_DAILY_LIMIT') ?? 500);
    return Number.isFinite(n) && n >= 0 ? n : 500;
  }

  // ── Settings ───────────────────────────────────────────────────────────────

  private async row(userId: string) {
    return this.prisma.reachSetting.upsert({
      where: { user_id: userId },
      create: { user_id: userId },
      update: {},
    });
  }

  async settings(userId: string) {
    const r = await this.row(userId);
    return {
      data_saver: r.data_saver,
      saver_mode: r.saver_mode,
      reminder_channel: r.reminder_channel,
      reminder_hour: r.reminder_hour,
      sms: {
        available: this.smsEnabled,
        phone:
          r.sms_phone && r.sms_phone_verified_at
            ? maskPhone(r.sms_phone)
            : null,
        verifying: !!r.sms_phone && !r.sms_phone_verified_at,
      },
      telegram: {
        available: this.telegram.enabled && !!this.telegram.botUsername,
        bot_username: this.telegram.botUsername || null,
        linked: !!r.telegram_chat_id,
        username: r.telegram_username,
      },
    };
  }

  async update(
    userId: string,
    dto: {
      data_saver?: boolean;
      saver_mode?: 'low' | 'audio';
      reminder_channel?: 'none' | Channel;
      reminder_hour?: number;
    },
  ) {
    const r = await this.row(userId);
    if (dto.reminder_channel === 'telegram' && !r.telegram_chat_id) {
      throw new BadRequestException('Link Telegram first');
    }
    if (
      dto.reminder_channel === 'sms' &&
      !(r.sms_phone && r.sms_phone_verified_at)
    ) {
      throw new BadRequestException('Add and confirm a phone number first');
    }
    if (dto.reminder_channel === 'sms' && !this.smsEnabled) {
      throw new BadRequestException('SMS reminders are not available yet');
    }
    await this.prisma.reachSetting.update({
      where: { user_id: userId },
      data: {
        data_saver: dto.data_saver,
        saver_mode: dto.saver_mode,
        reminder_channel: dto.reminder_channel,
        reminder_hour: dto.reminder_hour,
      },
    });
    return this.settings(userId);
  }

  /** What the lesson player needs: is data saver on, and in which mode. */
  async saver(userId: string): Promise<{ on: boolean; mode: 'low' | 'audio' }> {
    const r = await this.prisma.reachSetting.findUnique({
      where: { user_id: userId },
      select: { data_saver: true, saver_mode: true },
    });
    return {
      on: !!r?.data_saver,
      mode: r?.saver_mode === 'audio' ? 'audio' : 'low',
    };
  }

  // ── Phone for SMS ──────────────────────────────────────────────────────────

  async startPhone(userId: string, phone: string) {
    if (!this.smsEnabled)
      throw new BadRequestException('SMS reminders are not available yet');
    const e164 = normaliseEthiopianMobile(phone);
    if (!e164)
      throw new BadRequestException(
        'Enter an Ethiopian mobile number, like 0911 234 567',
      );
    const code = sixDigitCode();
    await this.row(userId);
    await this.prisma.reachSetting.update({
      where: { user_id: userId },
      data: {
        sms_phone: e164,
        sms_phone_verified_at: null,
        sms_code_hash: hashCode(code, this.pepper),
        sms_code_expires_at: new Date(Date.now() + CODE_TTL_MS),
        sms_code_attempts: 0,
        reminder_channel: undefined,
      },
    });
    await this.notifications.sendSms(
      e164,
      `Axumia: your code is ${code}. It works for 10 minutes.`,
    );
    return { phone: maskPhone(e164), expires_in_s: CODE_TTL_MS / 1000 };
  }

  async verifyPhone(userId: string, code: string) {
    const r = await this.row(userId);
    if (!r.sms_phone || !r.sms_code_hash || !r.sms_code_expires_at) {
      throw new BadRequestException('Ask for a code first');
    }
    if (
      r.sms_code_expires_at < new Date() ||
      r.sms_code_attempts >= MAX_CODE_ATTEMPTS
    ) {
      throw new BadRequestException(
        'This code has expired. Ask for a new one.',
      );
    }
    if (!sameHash(hashCode(code.trim(), this.pepper), r.sms_code_hash)) {
      await this.prisma.reachSetting.update({
        where: { user_id: userId },
        data: { sms_code_attempts: { increment: 1 } },
      });
      throw new BadRequestException('That code is not right');
    }
    // A number belongs to one account: whoever confirms it last gets its replies, and any
    // other account that had it stops getting texts there.
    const others = await this.prisma.reachSetting.findMany({
      where: { sms_phone: r.sms_phone, user_id: { not: userId } },
      select: { user_id: true, reminder_channel: true },
    });
    await this.prisma.$transaction([
      ...others.map((o) =>
        this.prisma.reachSetting.update({
          where: { user_id: o.user_id },
          data: {
            sms_phone: null,
            sms_phone_verified_at: null,
            sms_code_hash: null,
            sms_code_expires_at: null,
            reminder_channel: o.reminder_channel === 'sms' ? 'none' : undefined,
          },
        }),
      ),
      this.prisma.reachSetting.update({
        where: { user_id: userId },
        data: {
          sms_phone_verified_at: new Date(),
          sms_code_hash: null,
          sms_code_expires_at: null,
          sms_code_attempts: 0,
        },
      }),
    ]);
    return this.settings(userId);
  }

  async removePhone(userId: string) {
    const r = await this.row(userId);
    await this.prisma.reachSetting.update({
      where: { user_id: userId },
      data: {
        sms_phone: null,
        sms_phone_verified_at: null,
        sms_code_hash: null,
        sms_code_expires_at: null,
        reminder_channel: r.reminder_channel === 'sms' ? 'none' : undefined,
      },
    });
    return this.settings(userId);
  }

  // ── Telegram link ──────────────────────────────────────────────────────────

  /** A one-time code in a t.me deep link; the bot links the chat that sends /start <code>. */
  async telegramLink(userId: string) {
    if (!this.telegram.enabled || !this.telegram.botUsername) {
      throw new ServiceUnavailableException(
        'The Telegram bot is not set up yet',
      );
    }
    const code = randomBytes(18).toString('base64url');
    await this.row(userId);
    await this.prisma.reachSetting.update({
      where: { user_id: userId },
      data: {
        telegram_code_hash: hashCode(code, this.pepper),
        telegram_code_expires: new Date(Date.now() + LINK_TTL_MS),
      },
    });
    return {
      url: `https://t.me/${this.telegram.botUsername}?start=${code}`,
      expires_in_s: LINK_TTL_MS / 1000,
    };
  }

  async telegramUnlink(userId: string) {
    const r = await this.row(userId);
    await this.prisma.reachSetting.update({
      where: { user_id: userId },
      data: {
        telegram_chat_id: null,
        telegram_username: null,
        telegram_linked_at: null,
        reminder_channel:
          r.reminder_channel === 'telegram' ? 'none' : undefined,
      },
    });
    return this.settings(userId);
  }

  /** Links a chat to the account whose code it sent. Returns the user, or null. */
  async claimTelegramCode(
    code: string,
    chatId: bigint,
    username: string | null,
  ) {
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(code)) return null;
    const hash = hashCode(code, this.pepper);
    const r = await this.prisma.reachSetting.findUnique({
      where: { telegram_code_hash: hash },
    });
    if (!r || !r.telegram_code_expires || r.telegram_code_expires < new Date())
      return null;
    // A chat belongs to one account: linking it here unlinks it anywhere else
    await this.prisma.$transaction([
      this.prisma.reachSetting.updateMany({
        where: { telegram_chat_id: chatId, NOT: { user_id: r.user_id } },
        data: {
          telegram_chat_id: null,
          telegram_username: null,
          telegram_linked_at: null,
        },
      }),
      this.prisma.reachSetting.update({
        where: { user_id: r.user_id },
        data: {
          telegram_chat_id: chatId,
          telegram_username: username,
          telegram_linked_at: new Date(),
          telegram_code_hash: null,
          telegram_code_expires: null,
        },
      }),
    ]);
    return this.prisma.user.findUnique({
      where: { id: r.user_id },
      select: { id: true, first_name: true, role: true },
    });
  }

  async userForChat(chatId: bigint) {
    const r = await this.prisma.reachSetting.findUnique({
      where: { telegram_chat_id: chatId },
      select: { user_id: true },
    });
    if (!r) return null;
    return this.prisma.user.findFirst({
      where: { id: r.user_id, deleted_at: null, status: 'active' },
      select: {
        id: true,
        first_name: true,
        role: true,
        is_email_verified: true,
      },
    });
  }

  // ── Practice over a channel ────────────────────────────────────────────────

  private async smsSentToday(): Promise<number> {
    return this.prisma.channelPrompt.count({
      where: { channel: 'sms', sent_at: { gte: startOfLocalDay(new Date()) } },
    });
  }

  /** The next review question, from the open review session or a new one. */
  async nextQuestion(
    userId: string,
    channel: Channel,
  ): Promise<ChannelQuestion | null> {
    let session = await this.prisma.practiceSession.findFirst({
      where: { user_id: userId, kind: 'review', status: 'open' },
      orderBy: { started_at: 'desc' },
      select: { id: true },
    });
    if (!session) {
      try {
        const s = await this.practice.start(userId, { kind: 'review' });
        session = { id: s.id };
      } catch (err) {
        if (err instanceof HttpException && err.getStatus() === 422)
          return null;
        throw err;
      }
    }
    const view = await this.practice.view(session.id, userId);
    const item = view.items.find((i) => !i.answered);
    if (!item) {
      await this.practice.finish(session.id, userId);
      return this.nextQuestion(userId, channel);
    }
    const prompt = await this.prisma.channelPrompt.create({
      data: {
        user_id: userId,
        channel,
        kind: 'question',
        session_id: session.id,
        item_ref: item.ref,
      },
    });
    const options =
      item.type === 'true_false' ? ['True', 'False'] : item.options;
    return {
      prompt_id: prompt.id,
      text: questionText(item.stem, options, item.type),
      type: item.type,
      options,
    };
  }

  /**
   * Grades a reply to the latest open question on this channel. `reply` is an option index for
   * Telegram buttons, or the text of an SMS or Telegram message.
   */
  async answer(
    userId: string,
    channel: Channel,
    reply: { promptId?: string; option?: number; text?: string },
  ): Promise<ChannelFeedback | null> {
    const prompt = await this.prisma.channelPrompt.findFirst({
      where: {
        user_id: userId,
        channel,
        kind: 'question',
        answered_at: null,
        ...(reply.promptId ? { id: reply.promptId } : {}),
      },
      orderBy: { sent_at: 'desc' },
    });
    if (!prompt?.session_id || !prompt.item_ref) return null;
    const view = await this.practice.view(prompt.session_id, userId);
    const item = view.items.find((i) => i.ref === prompt.item_ref);
    if (!item || item.answered || view.status !== 'open') {
      await this.prisma.channelPrompt.update({
        where: { id: prompt.id },
        data: { answered_at: new Date() },
      });
      return {
        text: 'That question is already answered.',
        next: await this.nextQuestion(userId, channel),
      };
    }
    const optionCount = item.type === 'true_false' ? 2 : item.options.length;
    let answer: string;
    if (item.type === 'text') {
      if (!reply.text?.trim()) return null;
      answer = reply.text.trim();
    } else {
      const idx =
        reply.option ?? optionFromReply(reply.text ?? '', optionCount);
      if (idx === null || idx === undefined || idx < 0 || idx >= optionCount) {
        return {
          text: `Reply with a letter from A to ${OPTION_LETTERS[optionCount - 1]}.`,
          next: null,
        };
      }
      answer = String(idx);
    }
    const r = await this.practice.answer(prompt.session_id, userId, [
      { client_id: `ch${prompt.id.replace(/-/g, '')}`, ref: item.ref, answer },
    ]);
    const res = r.results[0];
    await this.prisma.channelPrompt.update({
      where: { id: prompt.id },
      data: { answered_at: new Date(), is_correct: res.is_correct },
    });
    const correctText =
      item.type === 'text'
        ? res.correct
        : res.correct
            .split(',')
            .map(
              (i) =>
                `${OPTION_LETTERS[Number(i)]}) ${(item.type === 'true_false' ? ['True', 'False'] : item.options)[Number(i)] ?? ''}`,
            )
            .join(', ');
    const lines = [
      res.is_correct ? 'Correct!' : `Not quite. The answer is ${correctText}.`,
    ];
    if (res.explanation) lines.push(res.explanation);
    let next: ChannelQuestion | null = null;
    if (r.finished) {
      lines.push(
        `Review done: ${r.correct} of ${r.answered} right. See you tomorrow.`,
      );
    } else if (
      channel === 'telegram' ||
      (await this.smsSentToday()) < this.smsDailyLimit
    ) {
      next = await this.nextQuestion(userId, channel);
    }
    return { text: lines.join('\n'), next };
  }

  // ── Reminders ──────────────────────────────────────────────────────────────

  /** Sends today's review reminders for this hour. Returns how many went out. */
  async sendReminders(
    now = new Date(),
  ): Promise<{ telegram: number; sms: number }> {
    const hour = localHour(now);
    const today = startOfLocalDay(now);
    const sent = { telegram: 0, sms: 0 };
    let smsLeft = this.smsEnabled
      ? this.smsDailyLimit - (await this.smsSentToday())
      : 0;
    const rows = await this.prisma.reachSetting.findMany({
      where: {
        reminder_channel: { in: ['telegram', 'sms'] },
        reminder_hour: hour,
        OR: [{ last_reminded_at: null }, { last_reminded_at: { lt: today } }],
      },
      take: 2000,
    });
    for (const r of rows) {
      const due = await this.prisma.skillMastery.count({
        where: {
          user_id: r.user_id,
          attempts: { gt: 0 },
          next_review_at: { lte: now },
        },
      });
      if (due === 0) continue;
      const text = `Axumia: ${due === 1 ? '1 skill is' : `${due} skills are`} fading and due for review today.`;
      try {
        if (
          r.reminder_channel === 'telegram' &&
          r.telegram_chat_id &&
          this.telegram.enabled
        ) {
          const app = this.telegram.webAppUrl;
          await this.telegram.sendMessage(
            r.telegram_chat_id,
            `${text} Send /review to start here.`,
            [
              [
                { text: 'Start review', callback_data: 'review' },
                ...(app
                  ? [{ text: 'Open Axumia', web_app: { url: app } }]
                  : []),
              ],
            ],
          );
          sent.telegram++;
        } else if (
          r.reminder_channel === 'sms' &&
          r.sms_phone &&
          r.sms_phone_verified_at
        ) {
          if (smsLeft <= 0) continue;
          await this.notifications.sendSms(
            r.sms_phone,
            `${text} Reply GO for a question by SMS.`,
          );
          smsLeft--;
          sent.sms++;
        } else {
          continue;
        }
        await this.prisma.$transaction([
          this.prisma.reachSetting.update({
            where: { user_id: r.user_id },
            data: { last_reminded_at: now },
          }),
          this.prisma.channelPrompt.create({
            data: {
              user_id: r.user_id,
              channel: r.reminder_channel,
              kind: 'reminder',
            },
          }),
        ]);
      } catch (err) {
        this.logger.warn(
          `Reminder for a learner failed: ${(err as Error).message}`,
        );
      }
    }
    return sent;
  }

  // ── SMS replies ────────────────────────────────────────────────────────────

  /**
   * A text message a learner sent to Axumia's SMS number. "GO" asks for a question, a letter
   * answers the last one, "STOP" ends SMS reminders. Unknown numbers get no answer (cost).
   */
  async smsReply(fromPhone: string, text: string): Promise<string | null> {
    if (!this.smsEnabled) return null;
    const e164 = normaliseEthiopianMobile(fromPhone);
    if (!e164) return null;
    const r = await this.prisma.reachSetting.findFirst({
      where: { sms_phone: e164, sms_phone_verified_at: { not: null } },
    });
    if (!r) return null;
    const word = text.trim().toUpperCase();
    let reply: string | null;
    if (word === 'STOP') {
      await this.prisma.reachSetting.update({
        where: { user_id: r.user_id },
        data: {
          reminder_channel: r.reminder_channel === 'sms' ? 'none' : undefined,
        },
      });
      reply = 'Axumia: SMS reminders are off. Turn them on again in Settings.';
    } else if (word === 'GO' || word === 'START') {
      const q = await this.nextQuestion(r.user_id, 'sms');
      reply = q ? q.text : 'Axumia: nothing to review right now.';
    } else {
      const fb = await this.answer(r.user_id, 'sms', { text });
      if (!fb) return null;
      reply = fb.next ? `${fb.text}\n\n${fb.next.text}` : fb.text;
    }
    if ((await this.smsSentToday()) >= this.smsDailyLimit) return null;
    await this.notifications.sendSms(e164, reply.slice(0, 600));
    return reply;
  }

  /** Staff only: register this API's webhook with Telegram. */
  async registerWebhook() {
    const secret = this.config.get<string>('TELEGRAM_WEBHOOK_SECRET') ?? '';
    const api = this.config.get<string>('API_PUBLIC_URL');
    if (!this.telegram.enabled || secret.length < 24 || !api) {
      throw new ConflictException(
        'Set TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET (24+ characters) and API_PUBLIC_URL first',
      );
    }
    await this.telegram.setWebhook(
      `${api.replace(/\/+$/, '')}/api/telegram/webhook`,
      secret,
    );
    return { registered: true };
  }

  assertMiniAppUser(user: { role: string; is_email_verified: boolean } | null) {
    if (!user) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'TELEGRAM_NOT_LINKED',
        message: 'Link Telegram in your Axumia settings first.',
      });
    }
    // Staff accounts sign in only with their password and two-step check, never from Telegram
    if (user.role === 'admin') {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'TELEGRAM_STAFF',
        message: 'Staff accounts sign in on the website.',
      });
    }
  }
}
