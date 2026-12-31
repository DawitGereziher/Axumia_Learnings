import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { toCsv } from '../common/csv/csv';
import { frontendUrl } from '../config/frontend-url';

/** The one answer to every sign-up, so the form never tells who is already on the list. */
export const SUBSCRIBE_MESSAGE =
  'Thank you. This address is on our newsletter list; every newsletter has a link to unsubscribe.';
export const UNSUBSCRIBE_MESSAGE =
  'You are unsubscribed and will not get the newsletter any more.';

const TOKEN_PATTERN = /^[0-9a-f]{64}$/;

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function newUnsubscribeToken(): string {
  return randomBytes(32).toString('hex');
}

/**
 * Newsletter sign-ups. NEWSLETTER_PROVIDER=none (the default and, for now, the only provider)
 * keeps the list in our own database; admins export it as CSV for whatever sends the mail.
 */
@Injectable()
export class NewsletterService {
  private readonly logger = new Logger(NewsletterService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {
    const provider = (
      this.config.get<string>('NEWSLETTER_PROVIDER') || 'none'
    ).toLowerCase();
    if (provider !== 'none') {
      this.logger.warn(
        `NEWSLETTER_PROVIDER="${provider}" is not supported yet; sign-ups are kept in the database.`,
      );
    }
  }

  /** Adds or re-adds an address. Same answer whether it is new, already there or unsubscribed. */
  async subscribe(email: string, source = 'web_footer') {
    const address = normaliseEmail(email);
    const now = new Date();
    try {
      const existing = await this.prisma.newsletterSubscriber.findUnique({
        where: { email: address },
        select: { id: true, unsubscribed_at: true },
      });
      if (!existing) {
        await this.prisma.newsletterSubscriber.create({
          data: {
            email: address,
            consent_at: now,
            unsubscribe_token: newUnsubscribeToken(),
            source,
          },
        });
      } else if (existing.unsubscribed_at) {
        // A new sign-up after unsubscribing is new consent; old links stop working.
        await this.prisma.newsletterSubscriber.update({
          where: { id: existing.id },
          data: {
            consent_at: now,
            unsubscribed_at: null,
            unsubscribe_token: newUnsubscribeToken(),
            source,
          },
        });
      }
    } catch (err) {
      // Two sign-ups for one address at once: the other request stored it.
      if ((err as { code?: string }).code !== 'P2002') throw err;
    }
    return { message: SUBSCRIBE_MESSAGE };
  }

  async unsubscribe(token: string | undefined) {
    const value = (token ?? '').trim().toLowerCase();
    if (!TOKEN_PATTERN.test(value)) {
      throw new NotFoundException('This unsubscribe link is not valid.');
    }
    const row = await this.prisma.newsletterSubscriber.findUnique({
      where: { unsubscribe_token: value },
      select: { id: true, unsubscribed_at: true },
    });
    if (!row)
      throw new NotFoundException('This unsubscribe link is not valid.');
    if (!row.unsubscribed_at) {
      await this.prisma.newsletterSubscriber.update({
        where: { id: row.id },
        data: { unsubscribed_at: new Date() },
      });
    }
    return { message: UNSUBSCRIBE_MESSAGE };
  }

  /** Current subscribers as CSV, with each person's own unsubscribe link for the mailing tool. */
  async exportCsv(): Promise<string> {
    const rows = await this.prisma.newsletterSubscriber.findMany({
      where: { unsubscribed_at: null },
      orderBy: { consent_at: 'asc' },
      select: {
        email: true,
        consent_at: true,
        source: true,
        unsubscribe_token: true,
      },
    });
    const base = frontendUrl(this.config.get<string>('FRONTEND_URL'));
    return toCsv(
      ['email', 'consent_at', 'source', 'unsubscribe_url'],
      rows.map((r) => [
        r.email,
        r.consent_at,
        r.source,
        `${base}/newsletter/unsubscribe?token=${r.unsubscribe_token}`,
      ]),
    );
  }
}
