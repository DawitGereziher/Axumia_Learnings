import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createSign } from 'crypto';
import { readFileSync } from 'fs';
import { PrismaService } from '../../prisma/prisma.service';
import { appMetrics } from '../../observability/metrics';

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

export interface PushMessage {
  title: string;
  body: string;
  /** Path inside the app, opened when the notification is tapped */
  link?: string | null;
  type: string;
}

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';

/**
 * Push notifications through Firebase Cloud Messaging, HTTP v1 API (platform checklist part 8).
 * Off until FCM_SERVICE_ACCOUNT_JSON (the service account key, as JSON) or
 * FCM_SERVICE_ACCOUNT_FILE (a path to it) is set. Signs its own OAuth token with the key, so it
 * needs no Firebase SDK. Never throws: a push that can't be sent must not undo the action.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private account: ServiceAccount | null | undefined;
  private accessToken: { value: string; expiresAt: number } | null = null;

  /** Replaced in tests */
  http: typeof fetch = (...args: Parameters<typeof fetch>) => fetch(...args);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  /** The service account, or null when push is off. Read once. */
  serviceAccount(): ServiceAccount | null {
    if (this.account !== undefined) return this.account;
    const json =
      this.config.get<string>('FCM_SERVICE_ACCOUNT_JSON') ||
      (this.config.get<string>('FCM_SERVICE_ACCOUNT_FILE')
        ? readFileSync(
            this.config.get<string>('FCM_SERVICE_ACCOUNT_FILE') as string,
            'utf8',
          )
        : '');
    if (!json) {
      this.account = null;
      return null;
    }
    const parsed = JSON.parse(json) as Partial<ServiceAccount>;
    if (!parsed.project_id || !parsed.client_email || !parsed.private_key) {
      throw new Error(
        'FCM service account must have project_id, client_email and private_key',
      );
    }
    this.account = parsed as ServiceAccount;
    return this.account;
  }

  get enabled(): boolean {
    return this.serviceAccount() !== null;
  }

  /** A signed JWT exchanged for an OAuth access token, cached until shortly before it expires. */
  private async token(account: ServiceAccount): Promise<string> {
    if (this.accessToken && this.accessToken.expiresAt > Date.now() + 60_000) {
      return this.accessToken.value;
    }
    const now = Math.floor(Date.now() / 1000);
    const header = Buffer.from(
      JSON.stringify({ alg: 'RS256', typ: 'JWT' }),
    ).toString('base64url');
    const claims = Buffer.from(
      JSON.stringify({
        iss: account.client_email,
        scope: SCOPE,
        aud: TOKEN_URL,
        iat: now,
        exp: now + 3600,
      }),
    ).toString('base64url');
    const signature = createSign('RSA-SHA256')
      .update(`${header}.${claims}`)
      .sign(account.private_key, 'base64url');
    const res = await this.http(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${header}.${claims}.${signature}`,
      }).toString(),
    });
    if (!res.ok) throw new Error(`Google token request failed: ${res.status}`);
    const data = (await res.json()) as {
      access_token: string;
      expires_in: number;
    };
    this.accessToken = {
      value: data.access_token,
      expiresAt: Date.now() + data.expires_in * 1000,
    };
    return data.access_token;
  }

  /** Sends to every device of the user; forgets devices Firebase says are gone. */
  async sendToUser(userId: string, message: PushMessage): Promise<number> {
    let sent = 0;
    try {
      const account = this.serviceAccount();
      if (!account) return 0;
      const devices = await this.prisma.pushDevice.findMany({
        where: { user_id: userId },
        select: { id: true, token: true },
      });
      if (devices.length === 0) return 0;
      const access = await this.token(account);
      for (const device of devices) {
        const outcome = await this.sendOne(
          account,
          access,
          device.token,
          message,
        );
        appMetrics.pushNotifications.inc({ outcome });
        if (outcome === 'sent') sent++;
        if (outcome === 'unregistered') {
          await this.prisma.pushDevice
            .delete({ where: { id: device.id } })
            .catch(() => undefined);
        }
      }
    } catch (err) {
      appMetrics.pushNotifications.inc({ outcome: 'error' });
      this.logger.warn(`Push to ${userId} failed: ${(err as Error).message}`);
    }
    return sent;
  }

  private async sendOne(
    account: ServiceAccount,
    access: string,
    token: string,
    message: PushMessage,
  ): Promise<'sent' | 'unregistered' | 'failed'> {
    const res = await this.http(
      `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.project_id)}/messages:send`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${access}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            token,
            notification: { title: message.title, body: message.body },
            data: { type: message.type, link: message.link ?? '' },
            android: { priority: 'high' },
            apns: { payload: { aps: { sound: 'default' } } },
          },
        }),
      },
    );
    if (res.ok) return 'sent';
    // 404 NOT_FOUND / UNREGISTERED: the app was removed or the token rotated
    if (res.status === 404) return 'unregistered';
    const text = await res.text().catch(() => '');
    if (/UNREGISTERED|registration-token-not-registered/.test(text))
      return 'unregistered';
    this.logger.warn(`FCM answered ${res.status} for a device`);
    return 'failed';
  }

  async registerDevice(
    userId: string,
    token: string,
    platform: string,
    locale?: string | null,
  ) {
    await this.prisma.pushDevice.upsert({
      where: { token },
      create: { user_id: userId, token, platform, locale: locale ?? null },
      update: {
        user_id: userId,
        platform,
        locale: locale ?? null,
        last_seen_at: new Date(),
      },
    });
    return { registered: true, pushEnabled: this.enabled };
  }

  async unregisterDevice(userId: string, token: string) {
    await this.prisma.pushDevice.deleteMany({
      where: { user_id: userId, token },
    });
    return { registered: false };
  }
}
