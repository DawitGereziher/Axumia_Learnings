import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../identity/audit.service';
import {
  FieldCipher,
  resolveEncryptionKey,
} from '../../common/crypto/field-cipher';
import { JOB_EMAIL, QUEUE_NOTIFICATIONS } from '../../queue/queue.constants';
import { PrivacySettings } from '../privacy.settings';
import {
  AGE_STATUS,
  AgeStatus,
  CONSENT_PURPOSE,
  PRIVACY_ERRORS,
} from '../privacy.constants';
import {
  classifyAge,
  isPlausibleBirthDate,
  parseIsoDate,
  toDbDate,
  todayIn,
} from '../age';
import { ConsentService } from '../consent/consent.service';
import { endAllSessions, RequestContext } from '../sessions';

const DAY = 86_400_000;
const GUARDIAN_REQUESTS_PER_DAY = 3;

/** Statuses that may pay, book, post and teach */
export const PARTICIPATING: ReadonlySet<string> = new Set([
  AGE_STATUS.ADULT,
  AGE_STATUS.MINOR_CONSENTED,
]);

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return '•••';
  return `${local.slice(0, 1)}•••@${domain}`;
}

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

export interface PrivacyStatus {
  age_status: AgeStatus;
  needs_age: boolean;
  needs_terms: boolean;
  needs_guardian: boolean;
  guardian_request: {
    email_masked: string;
    status: string;
    expires_at: Date;
  } | null;
  may_participate: boolean;
  terms_version: string;
  privacy_version: string;
  marketing_email: boolean;
  deletion_scheduled_for: Date | null;
  limits: { min_age: number; consent_age: number };
}

/**
 * Age gate and guardian consent (D-05). Learners under PRIVACY_MIN_AGE cannot hold an account;
 * under PRIVACY_CONSENT_AGE they need a parent or guardian's approval before they can pay,
 * book, post publicly or teach.
 */
@Injectable()
export class AgeGateService {
  private readonly logger = new Logger(AgeGateService.name);
  private readonly cipher: FieldCipher;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: PrivacySettings,
    private readonly consents: ConsentService,
    private readonly audit: AuditService,
    config: ConfigService,
    @InjectQueue(QUEUE_NOTIFICATIONS) private readonly notifications: Queue,
  ) {
    this.cipher = new FieldCipher(
      resolveEncryptionKey({
        NODE_ENV: config.get<string>('NODE_ENV'),
        ENCRYPTION_KEY: config.get<string>('ENCRYPTION_KEY'),
      }),
      'guardian',
    );
  }

  async status(userId: string): Promise<PrivacyStatus> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { age_status: true, role: true, deletion_scheduled_for: true },
    });
    if (!user) throw new NotFoundException('Account not found');
    const consents = await this.consents.current(userId);
    const guardian = await this.prisma.guardianConsent.findFirst({
      where: { user_id: userId },
      orderBy: { created_at: 'desc' },
      select: { guardian_email_masked: true, status: true, expires_at: true },
    });
    const ageStatus = user.age_status as AgeStatus;
    const needsTerms = !this.consents.hasCurrentLegalAcceptance(consents);
    const needsAge = ageStatus === AGE_STATUS.UNKNOWN;
    const needsGuardian = ageStatus === AGE_STATUS.MINOR_PENDING;
    const limits = this.settings.ageLimits;
    return {
      age_status: ageStatus,
      needs_age: needsAge,
      needs_terms: needsTerms,
      needs_guardian: needsGuardian,
      guardian_request: guardian
        ? {
            email_masked: guardian.guardian_email_masked,
            status: guardian.status,
            expires_at: guardian.expires_at,
          }
        : null,
      may_participate:
        user.role === 'admin' || (!needsTerms && PARTICIPATING.has(ageStatus)),
      terms_version: this.settings.termsVersion,
      privacy_version: this.settings.privacyVersion,
      marketing_email: !!consents[CONSENT_PURPOSE.MARKETING_EMAIL]?.granted,
      deletion_scheduled_for: user.deletion_scheduled_for,
      limits: { min_age: limits.minAge, consent_age: limits.consentAge },
    };
  }

  /**
   * Completes what sign-up could not ask (OAuth sign-up, accounts from before phase 7): date of
   * birth, acceptance of the current terms and privacy notice, and the marketing choice.
   */
  async completeOnboarding(
    userId: string,
    input: {
      birth_date?: string;
      accept_terms?: boolean;
      marketing_email?: boolean;
    },
    ctx: RequestContext,
  ): Promise<PrivacyStatus> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { age_status: true },
    });
    if (!user) throw new NotFoundException('Account not found');

    let nextStatus: AgeStatus | null = null;
    let birth: Date | null = null;
    if (user.age_status === AGE_STATUS.UNKNOWN) {
      const parsed = parseIsoDate(input.birth_date);
      const today = todayIn();
      if (!parsed || !isPlausibleBirthDate(parsed, today)) {
        throw new BadRequestException('Enter your date of birth (YYYY-MM-DD)');
      }
      const band = classifyAge(parsed, today, this.settings.ageLimits);
      if (band === 'too_young') {
        await this.closeTooYoung(userId);
        throw new ForbiddenException({
          code: PRIVACY_ERRORS.TOO_YOUNG,
          message: `You need to be at least ${this.settings.ageLimits.minAge} to have an Axumia account. A parent or guardian can create one for you.`,
        });
      }
      nextStatus =
        band === 'adult' ? AGE_STATUS.ADULT : AGE_STATUS.MINOR_PENDING;
      birth = toDbDate(parsed);
    } else if (input.birth_date !== undefined) {
      throw new BadRequestException(
        'Your date of birth is already recorded. Contact support to correct it.',
      );
    }

    const entries = input.accept_terms
      ? this.consents.currentLegalAcceptance()
      : [];
    if (typeof input.marketing_email === 'boolean') {
      entries.push({
        purpose: CONSENT_PURPOSE.MARKETING_EMAIL,
        granted: input.marketing_email,
      });
    }
    await this.prisma.$transaction(async (tx) => {
      if (nextStatus) {
        await tx.user.update({
          where: { id: userId },
          data: { age_status: nextStatus, birth_date: birth },
          select: { id: true },
        });
      }
      await this.consents.record(userId, entries, 'prompt', ctx, tx);
    });
    return this.status(userId);
  }

  /** A learner under the consent age names a parent or guardian, who gets an approval link. */
  async requestGuardianConsent(userId: string, guardianEmail: string) {
    const email = (guardianEmail ?? '').trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new BadRequestException('Enter a valid email address');
    }
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { age_status: true, email: true, first_name: true },
    });
    if (!user) throw new NotFoundException('Account not found');
    if (user.age_status !== AGE_STATUS.MINOR_PENDING) {
      throw new BadRequestException('No guardian approval is needed');
    }
    if (email === user.email.toLowerCase()) {
      throw new BadRequestException(
        "Enter your parent or guardian's email, not your own",
      );
    }
    const today = await this.prisma.guardianConsent.count({
      where: {
        user_id: userId,
        created_at: { gte: new Date(Date.now() - DAY) },
      },
    });
    if (today >= GUARDIAN_REQUESTS_PER_DAY) {
      throw new HttpException(
        {
          code: PRIVACY_ERRORS.RATE_LIMITED,
          message: 'Too many requests today. Please try again tomorrow.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(
      Date.now() + this.settings.number('PRIVACY_GUARDIAN_LINK_DAYS') * DAY,
    );
    await this.prisma.$transaction(async (tx) => {
      await tx.guardianConsent.updateMany({
        where: { user_id: userId, status: 'pending' },
        data: { status: 'superseded' },
      });
      await tx.guardianConsent.create({
        data: {
          user_id: userId,
          guardian_email_encrypted: this.cipher.encrypt(email),
          guardian_email_masked: maskEmail(email),
          token_hash: sha256(token),
          expires_at: expiresAt,
        },
      });
    });

    const link = `${this.settings.frontendUrl}/guardian-consent?token=${encodeURIComponent(token)}`;
    const name = (user.first_name || 'Your child').replace(/[<>&"']/g, '');
    try {
      await this.notifications.add(JOB_EMAIL, {
        to: email,
        subject: `${name} would like your approval to use Axumia Learnings`,
        html:
          `<p>${name} has made an account on Axumia Learnings, an online learning platform, and gave your email as their parent or guardian.</p>` +
          `<p>Because they are under ${this.settings.ageLimits.consentAge}, they need your approval before they can buy courses, book tutors or post publicly.</p>` +
          `<p><a href="${link}">Review and decide</a></p>` +
          `<p>The link works until ${expiresAt.toISOString().slice(0, 10)}. If you don't know this person, you can ignore this email.</p>`,
      });
    } catch (err) {
      this.logger.warn(
        `Could not queue a guardian email: ${(err as Error).message}`,
      );
    }
    return { email_masked: maskEmail(email), expires_at: expiresAt };
  }

  private async findGuardianRequest(token: string) {
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) {
      throw new NotFoundException('This link is not valid');
    }
    const request = await this.prisma.guardianConsent.findUnique({
      where: { token_hash: sha256(token) },
      include: {
        user: {
          select: { id: true, first_name: true, age_status: true },
        },
      },
    });
    if (!request) throw new NotFoundException('This link is not valid');
    return request;
  }

  /** What the guardian sees before deciding: the learner's first name only. */
  async describeGuardianRequest(token: string) {
    const request = await this.findGuardianRequest(token);
    const expired =
      request.status === 'pending' && request.expires_at < new Date();
    return {
      learner_first_name: request.user.first_name || null,
      status: expired ? 'expired' : request.status,
      expires_at: request.expires_at,
      consent_age: this.settings.ageLimits.consentAge,
      privacy_version: this.settings.privacyVersion,
    };
  }

  async decideGuardianRequest(
    token: string,
    decision: 'approve' | 'refuse',
    ctx: RequestContext,
  ) {
    const request = await this.findGuardianRequest(token);
    if (request.status !== 'pending' || request.expires_at < new Date()) {
      throw new BadRequestException(
        'This request has already been answered or has expired',
      );
    }
    const approve = decision === 'approve';
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.guardianConsent.updateMany({
        where: { id: request.id, status: 'pending' },
        data: {
          status: approve ? 'approved' : 'refused',
          decided_at: new Date(),
        },
      });
      if (updated.count !== 1) {
        throw new BadRequestException('This request has already been answered');
      }
      await tx.user.update({
        where: { id: request.user_id },
        data: {
          age_status: approve
            ? AGE_STATUS.MINOR_CONSENTED
            : AGE_STATUS.MINOR_REFUSED,
          ...(approve
            ? {}
            : {
                deletion_requested_at: new Date(),
                deletion_scheduled_for: new Date(),
              }),
        },
        select: { id: true },
      });
      await this.consents.record(
        request.user_id,
        [{ purpose: CONSENT_PURPOSE.GUARDIAN, granted: approve }],
        'guardian_link',
        ctx,
        tx,
      );
      if (!approve)
        await endAllSessions(tx, request.user_id, 'guardian_refused');
    });
    await this.audit.record({
      action: approve
        ? 'privacy.guardian.approved'
        : 'privacy.guardian.refused',
      targetType: 'user',
      targetId: request.user_id,
    });
    return { status: approve ? 'approved' : 'refused' };
  }

  /** Under the minimum age: the account is closed straight away by the erasure job. */
  private async closeTooYoung(userId: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          deletion_requested_at: new Date(),
          deletion_scheduled_for: new Date(),
        },
        select: { id: true },
      });
      await endAllSessions(tx, userId, 'under_minimum_age');
    });
    await this.audit.record({
      action: 'privacy.age.too_young',
      targetType: 'user',
      targetId: userId,
    });
  }

  /** Server-side check behind @RequireParticipation(). */
  async assertMayParticipate(userId: string, role?: string) {
    if (role === 'admin') return;
    const s = await this.status(userId);
    if (s.may_participate) return;
    if (s.needs_age || s.needs_terms) {
      throw new ForbiddenException({
        code: PRIVACY_ERRORS.ONBOARDING_REQUIRED,
        message:
          'Please confirm your date of birth and accept the current terms first.',
      });
    }
    throw new ForbiddenException({
      code: PRIVACY_ERRORS.GUARDIAN_CONSENT_REQUIRED,
      message:
        'A parent or guardian needs to approve your account before you can do this.',
    });
  }

  /** Daily: learners who reach the consent age become adults. */
  async promoteComingOfAge(now = new Date()): Promise<number> {
    const today = todayIn(undefined, now);
    const consentAge = this.settings.ageLimits.consentAge;
    // Born on or before today minus consentAge years. 29 Feb counts from 1 Mar.
    const cutoff = new Date(
      Date.UTC(today.year - consentAge, today.month - 1, today.day),
    );
    const result = await this.prisma.user.updateMany({
      where: {
        age_status: {
          in: [AGE_STATUS.MINOR_PENDING, AGE_STATUS.MINOR_CONSENTED],
        },
        birth_date: { lte: cutoff },
        deletion_scheduled_for: null,
      },
      data: { age_status: AGE_STATUS.ADULT },
    });
    return result.count;
  }
}
