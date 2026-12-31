import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { createHash, randomInt, timingSafeEqual } from 'crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { JOB_EMAIL, QUEUE_NOTIFICATIONS } from '../../queue/queue.constants';
import { PRIVACY_ERRORS, RequestKind } from '../privacy.constants';

const CODE_TTL_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const MAX_CODES_PER_HOUR = 5;

export function hashCode(requestId: string, code: string): string {
  return createHash('sha256').update(`${requestId}:${code}`).digest('hex');
}

export interface CodeEmail {
  subject: string;
  /** Plain-text lead, shown above the code */
  lead: string;
  /** Plain-text line under the code */
  footer?: string;
}

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ] as string,
  );

/**
 * One-time 6-digit codes sent to the account's email, to confirm a step that cannot be undone
 * or that sends money somewhere new: account deletion and a new payout destination. Codes are
 * stored only as hashes, live 15 minutes and allow 5 tries.
 */
@Injectable()
export class EmailCodeService {
  private readonly logger = new Logger(EmailCodeService.name);

  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(QUEUE_NOTIFICATIONS) private readonly notifications: Queue,
  ) {}

  async issue(
    userId: string,
    kind: RequestKind,
    email: CodeEmail,
    metadata?: Prisma.InputJsonValue,
  ): Promise<{ request_id: string; expires_at: Date }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true },
    });
    if (!user) throw new BadRequestException('Account not found');

    const recent = await this.prisma.privacyRequest.count({
      where: {
        user_id: userId,
        kind,
        created_at: { gte: new Date(Date.now() - 60 * 60 * 1000) },
        code_hash: { not: null },
      },
    });
    if (recent >= MAX_CODES_PER_HOUR) {
      throw new HttpException(
        {
          code: PRIVACY_ERRORS.RATE_LIMITED,
          message: 'Too many codes requested. Please try again in an hour.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const expiresAt = new Date(Date.now() + CODE_TTL_MS);
    const request = await this.prisma.$transaction(async (tx) => {
      // Only the newest code of a kind works
      await tx.privacyRequest.updateMany({
        where: { user_id: userId, kind, status: 'pending_code' },
        data: { status: 'expired', code_hash: null },
      });
      const created = await tx.privacyRequest.create({
        data: {
          user_id: userId,
          kind,
          status: 'pending_code',
          code_expires_at: expiresAt,
          metadata,
        },
      });
      return tx.privacyRequest.update({
        where: { id: created.id },
        data: { code_hash: hashCode(created.id, code) },
      });
    });

    const html =
      `<p>${escapeHtml(email.lead)}</p>` +
      `<p style="font-size:28px;letter-spacing:6px;font-weight:700">${code}</p>` +
      `<p>The code works for 15 minutes.${email.footer ? ' ' + escapeHtml(email.footer) : ''}</p>` +
      `<p>If you didn't ask for this, you can ignore this email, and consider changing your password.</p>`;
    try {
      await this.notifications.add(JOB_EMAIL, {
        to: user.email,
        subject: email.subject,
        html,
      });
    } catch (err) {
      this.logger.warn(
        `Could not queue a ${kind} code email: ${(err as Error).message}`,
      );
    }
    return { request_id: request.id, expires_at: expiresAt };
  }

  /**
   * Checks a code and marks its request confirmed. `matches` can require the request's metadata
   * to belong to the step being confirmed (for example the same payout destination).
   */
  async verify(
    userId: string,
    kind: RequestKind,
    code: string,
    matches?: (metadata: Prisma.JsonValue) => boolean,
  ) {
    const invalid = () =>
      new BadRequestException({
        code: PRIVACY_ERRORS.CODE_INVALID,
        message: 'That code is not right or has expired. Request a new one.',
      });
    if (!/^\d{6}$/.test(code ?? '')) throw invalid();

    const request = await this.prisma.privacyRequest.findFirst({
      where: { user_id: userId, kind, status: 'pending_code' },
      orderBy: { created_at: 'desc' },
    });
    if (
      !request ||
      !request.code_hash ||
      !request.code_expires_at ||
      request.code_expires_at.getTime() < Date.now() ||
      request.code_attempts >= MAX_ATTEMPTS
    ) {
      throw invalid();
    }
    const expected = Buffer.from(request.code_hash, 'hex');
    const given = Buffer.from(hashCode(request.id, code), 'hex');
    const ok =
      expected.length === given.length && timingSafeEqual(expected, given);
    if (!ok || (matches && !matches(request.metadata))) {
      await this.prisma.privacyRequest.update({
        where: { id: request.id },
        data: { code_attempts: { increment: 1 } },
      });
      throw invalid();
    }
    // Conditional update, so the same code cannot be used twice in parallel
    const used = await this.prisma.privacyRequest.updateMany({
      where: { id: request.id, status: 'pending_code' },
      data: { status: 'confirmed', code_hash: null },
    });
    if (used.count !== 1) throw invalid();
    return request;
  }
}
