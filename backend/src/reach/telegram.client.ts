import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface InlineButton {
  text: string;
  callback_data?: string;
  url?: string;
  web_app?: { url: string };
}

/**
 * The few Telegram Bot API calls the bot needs (phase D). Off until TELEGRAM_BOT_TOKEN is set;
 * then every call is a POST to api.telegram.org with plain-text messages (no markup to escape).
 */
@Injectable()
export class TelegramClient {
  private readonly logger = new Logger(TelegramClient.name);

  constructor(private readonly config: ConfigService) {}

  get token(): string {
    return this.config.get<string>('TELEGRAM_BOT_TOKEN') ?? '';
  }

  get enabled(): boolean {
    return /^\d{5,}:[A-Za-z0-9_-]{30,}$/.test(this.token);
  }

  get botUsername(): string {
    return (this.config.get<string>('TELEGRAM_BOT_USERNAME') ?? '').replace(
      /^@/,
      '',
    );
  }

  /** Where the mini app opens (the web app's /tg page), if configured. */
  get webAppUrl(): string | null {
    const base = this.config.get<string>('FRONTEND_URL');
    return base ? `${base.replace(/\/+$/, '')}/tg` : null;
  }

  private async call(
    method: string,
    body: Record<string, unknown>,
  ): Promise<unknown> {
    if (!this.enabled) {
      this.logger.debug(`Telegram is off; skipped ${method}`);
      return null;
    }
    const res = await fetch(
      `https://api.telegram.org/bot${this.token}/${method}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      },
    );
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      description?: string;
      result?: unknown;
    } | null;
    if (!res.ok || !data?.ok) {
      throw new Error(
        `Telegram ${method} failed: ${data?.description ?? res.status}`,
      );
    }
    return data.result;
  }

  async sendMessage(
    chatId: bigint | number,
    text: string,
    buttons?: InlineButton[][],
  ) {
    return this.call('sendMessage', {
      chat_id: chatId.toString(),
      text: text.slice(0, 4000),
      ...(buttons ? { reply_markup: { inline_keyboard: buttons } } : {}),
    });
  }

  async answerCallback(callbackId: string, text?: string) {
    return this.call('answerCallbackQuery', {
      callback_query_id: callbackId,
      ...(text ? { text: text.slice(0, 190) } : {}),
    });
  }

  /** Points Telegram at this API's webhook; staff run it once after setting the token. */
  async setWebhook(url: string, secret: string) {
    return this.call('setWebhook', {
      url,
      secret_token: secret,
      allowed_updates: ['message', 'callback_query'],
      drop_pending_updates: true,
    });
  }
}
