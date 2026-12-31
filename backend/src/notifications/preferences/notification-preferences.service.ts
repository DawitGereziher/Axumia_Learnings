import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { NOTIFICATION_CATEGORIES, type NotificationCategory } from '../catalog';
import type {
  DigestFrequency,
  UpdateNotificationSettingsDto,
} from './notification-preferences.dto';

export interface NotificationSettings {
  email_off: string[];
  push_off: string[];
  digest: DigestFrequency;
}

const DEFAULTS: NotificationSettings = {
  email_off: [],
  push_off: [],
  digest: 'off',
};

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

/**
 * What each person wants to hear about and how (platform checklist part 8). Categories in
 * notifications/catalog can be turned off per channel; `account` messages (codes, password,
 * payout account changes, deletion, welcome) always go out. The in-app inbox always keeps the
 * record, so turning off email or push never loses a notification.
 */
@Injectable()
export class NotificationPreferencesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async get(userId: string): Promise<NotificationSettings> {
    const row = await this.prisma.notificationSetting.findUnique({
      where: { user_id: userId },
      select: { email_off: true, push_off: true, digest: true },
    });
    if (!row) return { ...DEFAULTS };
    return {
      email_off: row.email_off,
      push_off: row.push_off,
      digest: (row.digest as DigestFrequency) ?? 'off',
    };
  }

  async update(
    userId: string,
    dto: UpdateNotificationSettingsDto,
  ): Promise<NotificationSettings> {
    const data = {
      ...(dto.email_off ? { email_off: [...new Set(dto.email_off)] } : {}),
      ...(dto.push_off ? { push_off: [...new Set(dto.push_off)] } : {}),
      ...(dto.digest ? { digest: dto.digest } : {}),
    };
    await this.prisma.notificationSetting.upsert({
      where: { user_id: userId },
      create: { user_id: userId, ...data },
      update: data,
    });
    return this.get(userId);
  }

  async allowsEmail(
    userId: string | null | undefined,
    category: NotificationCategory,
  ): Promise<boolean> {
    if (!userId || category === 'account') return true;
    return !(await this.get(userId)).email_off.includes(category);
  }

  async allowsPush(
    userId: string,
    category: NotificationCategory,
  ): Promise<boolean> {
    if (category === 'account') return true;
    return !(await this.get(userId)).push_off.includes(category);
  }

  private secret(): string {
    const secret =
      this.config.get<string>('NOTIFICATION_TOKEN_SECRET') ||
      this.config.get<string>('JWT_SECRET');
    if (!secret) throw new Error('JWT_SECRET is not set');
    return secret;
  }

  private sign(payload: string): string {
    return createHmac('sha256', this.secret())
      .update(`unsubscribe:${payload}`)
      .digest('base64url');
  }

  /**
   * A token for the one-click "stop emails about …" link in an email footer. It names one
   * person and one category, never expires (old emails keep working) and can do nothing else.
   */
  unsubscribeToken(userId: string, category: NotificationCategory): string {
    const payload = `${userId}:${category}`;
    return `${b64url(payload)}.${this.sign(payload)}`;
  }

  /** Turns off email for the token's category. Answers the same for a valid token used twice. */
  async unsubscribe(token: string): Promise<{ category: string }> {
    const [encoded, signature] = token.split('.');
    const payload = Buffer.from(encoded ?? '', 'base64url').toString('utf8');
    const expected = Buffer.from(this.sign(payload));
    const given = Buffer.from(signature ?? '');
    const [userId, category] = payload.split(':');
    if (
      expected.length !== given.length ||
      !timingSafeEqual(expected, given) ||
      !userId ||
      !(NOTIFICATION_CATEGORIES as readonly string[]).includes(category)
    ) {
      throw new BadRequestException('This unsubscribe link is not valid.');
    }
    const current = await this.get(userId);
    if (!current.email_off.includes(category)) {
      await this.prisma.notificationSetting
        .upsert({
          where: { user_id: userId },
          create: { user_id: userId, email_off: [category] },
          update: { email_off: [...current.email_off, category] },
        })
        .catch(() => {
          // The account was deleted since the email was sent: nothing left to unsubscribe.
        });
    }
    return { category };
  }
}
