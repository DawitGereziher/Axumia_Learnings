import { Injectable, Logger } from '@nestjs/common';
import { ReachService, type ChannelQuestion } from './reach.service';
import { TelegramClient, type InlineButton } from './telegram.client';
import { OPTION_LETTERS } from './reach-rules';

interface TgUser {
  id: number;
  username?: string;
}
interface TgMessage {
  chat: { id: number; type: string };
  from?: TgUser;
  text?: string;
}
export interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  callback_query?: {
    id: string;
    from: TgUser;
    data?: string;
    message?: TgMessage;
  };
}

const HELP =
  "Axumia bot: /review for today's questions, /today for what is due, /stop to end reminders.";

/** Handles what people send the Telegram bot (phase D). Private chats only. */
@Injectable()
export class TelegramBotService {
  private readonly logger = new Logger(TelegramBotService.name);

  constructor(
    private readonly reach: ReachService,
    private readonly tg: TelegramClient,
  ) {}

  private buttons(q: ChannelQuestion): InlineButton[][] | undefined {
    if (q.type === 'text') return undefined;
    // Two answers a row keeps buttons readable on a small phone
    const row: InlineButton[] = q.options.map((_, i) => ({
      text: OPTION_LETTERS[i],
      callback_data: `a:${q.prompt_id}:${i}`,
    }));
    const rows: InlineButton[][] = [];
    for (let i = 0; i < row.length; i += 2) rows.push(row.slice(i, i + 2));
    return rows;
  }

  private async sendQuestion(chatId: number, q: ChannelQuestion | null) {
    if (!q) {
      await this.tg.sendMessage(
        chatId,
        'Nothing to review right now. Practise on Axumia and come back tomorrow.',
      );
      return;
    }
    const hint = q.type === 'text' ? '\n\nReply with your answer.' : '';
    await this.tg.sendMessage(chatId, `${q.text}${hint}`, this.buttons(q));
  }

  async handle(update: TgUpdate): Promise<void> {
    try {
      if (update.callback_query)
        return await this.onCallback(update.callback_query);
      if (update.message?.text && update.message.chat.type === 'private') {
        return await this.onText(update.message);
      }
    } catch (err) {
      this.logger.error(
        `Telegram update ${update.update_id} failed: ${(err as Error).message}`,
      );
    }
  }

  private async onText(msg: TgMessage) {
    const chatId = msg.chat.id;
    const text = (msg.text ?? '').trim();
    const start = /^\/start(?:@\w+)?(?:\s+(\S+))?$/.exec(text);
    if (start) {
      if (start[1]) {
        const user = await this.reach.claimTelegramCode(
          start[1],
          BigInt(chatId),
          msg.from?.username ?? null,
        );
        await this.tg.sendMessage(
          chatId,
          user
            ? `Linked to Axumia${user.first_name ? ` as ${user.first_name}` : ''}. ${HELP}`
            : 'That link has expired. Open Axumia, go to Settings → Telegram and link again.',
        );
        return;
      }
      const linked = await this.reach.userForChat(BigInt(chatId));
      await this.tg.sendMessage(
        chatId,
        linked
          ? HELP
          : 'Welcome! To use this bot, open Axumia, go to Settings → Telegram and press "Link Telegram".',
      );
      return;
    }
    const user = await this.reach.userForChat(BigInt(chatId));
    if (!user) {
      await this.tg.sendMessage(
        chatId,
        'This chat is not linked to an Axumia account yet. Open Axumia → Settings → Telegram.',
      );
      return;
    }
    if (/^\/review\b/.test(text)) {
      await this.sendQuestion(
        chatId,
        await this.reach.nextQuestion(user.id, 'telegram'),
      );
    } else if (/^\/today\b/.test(text)) {
      const q = await this.reach.nextQuestion(user.id, 'telegram');
      await this.tg.sendMessage(
        chatId,
        q ? 'Your review is ready:' : 'Nothing is due today.',
      );
      if (q) await this.sendQuestion(chatId, q);
    } else if (/^\/stop\b/.test(text)) {
      await this.reach.update(user.id, { reminder_channel: 'none' });
      await this.tg.sendMessage(
        chatId,
        'Reminders are off. Send /review any time to practise.',
      );
    } else if (/^\/help\b/.test(text)) {
      await this.tg.sendMessage(chatId, HELP);
    } else {
      // A typed answer to the last question, or a letter
      const fb = await this.reach.answer(user.id, 'telegram', { text });
      if (!fb) {
        await this.tg.sendMessage(chatId, HELP);
        return;
      }
      await this.tg.sendMessage(chatId, fb.text);
      if (fb.next) await this.sendQuestion(chatId, fb.next);
    }
  }

  private async onCallback(cb: NonNullable<TgUpdate['callback_query']>) {
    const chatId = cb.message?.chat.id ?? cb.from.id;
    const user = await this.reach.userForChat(BigInt(cb.from.id));
    if (!user) {
      await this.tg.answerCallback(
        cb.id,
        'Link this chat in Axumia settings first.',
      );
      return;
    }
    if (cb.data === 'review') {
      await this.tg.answerCallback(cb.id);
      await this.sendQuestion(
        chatId,
        await this.reach.nextQuestion(user.id, 'telegram'),
      );
      return;
    }
    const m = /^a:([0-9a-f-]{36}):(\d{1,2})$/.exec(cb.data ?? '');
    if (!m) {
      await this.tg.answerCallback(cb.id);
      return;
    }
    const fb = await this.reach.answer(user.id, 'telegram', {
      promptId: m[1],
      option: Number(m[2]),
    });
    await this.tg.answerCallback(
      cb.id,
      fb
        ? fb.text.startsWith('Correct')
          ? 'Correct!'
          : 'Not quite'
        : undefined,
    );
    if (!fb) {
      await this.tg.sendMessage(
        chatId,
        'That question has expired. Send /review for a new one.',
      );
      return;
    }
    await this.tg.sendMessage(chatId, fb.text);
    if (fb.next) await this.sendQuestion(chatId, fb.next);
  }
}
