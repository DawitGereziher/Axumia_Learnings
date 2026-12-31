import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../identity/audit.service';
import { LedgerService } from '../../finance/ledger/ledger.service';
import { StorageService } from '../../storage/storage.service';
import { JOB_EMAIL, QUEUE_NOTIFICATIONS } from '../../queue/queue.constants';
import { EmailCodeService } from '../codes/email-code.service';
import { KycVaultService, documentKeys } from '../kyc/kyc-vault.service';
import { PrivacySettings } from '../privacy.settings';
import { PRIVACY_ERRORS, REQUEST_KIND } from '../privacy.constants';
import { endAllSessions } from '../sessions';

const DAY = 86_400_000;

export interface DeletionBlocker {
  code:
    | 'INSTRUCTOR_BALANCE'
    | 'PAYOUT_IN_PROGRESS'
    | 'HELP_SESSION_OPEN'
    | 'BOOKING_OPEN'
    | 'REFUND_PENDING';
  message: string;
}

/** The address an erased account keeps, so the unique email column stays valid. */
export const erasedEmail = (userId: string) =>
  `deleted-${userId}@deleted.invalid`;

/**
 * Right to erasure (PDP 1321/2024; GDPR Art. 17). A confirmed request closes every session and
 * waits PRIVACY_DELETION_GRACE_DAYS, during which signing in and cancelling undoes it. Then the
 * account is anonymised: personal details and sign-in methods go; payments, receipts, payouts and
 * the ledger stay under the legal duty to keep financial records, linked only to an anonymous id.
 */
@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly codes: EmailCodeService,
    private readonly ledger: LedgerService,
    private readonly kycVault: KycVaultService,
    private readonly settings: PrivacySettings,
    private readonly audit: AuditService,
    @InjectQueue(QUEUE_NOTIFICATIONS) private readonly notifications: Queue,
    @Optional() private readonly storage?: StorageService,
  ) {}

  /** Money or sessions in flight that must finish first, so nobody loses what they are owed. */
  async blockers(userId: string): Promise<DeletionBlocker[]> {
    const out: DeletionBlocker[] = [];
    const profile = await this.prisma.instructorProfile.findUnique({
      where: { user_id: userId },
      select: { id: true },
    });
    if (profile) {
      const balances = await this.ledger.instructorBalances(profile.id);
      if (balances.available > 0n || balances.held > 0n) {
        out.push({
          code: 'INSTRUCTOR_BALANCE',
          message:
            'You have earnings on your account. Request a payout of your available balance first; held earnings become available after their waiting period.',
        });
      }
      const payouts = await this.prisma.payout.count({
        where: {
          instructor_id: profile.id,
          status: { in: ['pending', 'processing'] },
        },
      });
      if (payouts > 0 || balances.inFlight > 0n) {
        out.push({
          code: 'PAYOUT_IN_PROGRESS',
          message: 'A payout to you is still being processed.',
        });
      }
    }
    const helpSessions = await this.prisma.helpSession.count({
      where: {
        status: { in: ['scheduled', 'in_progress', 'disputed'] },
        OR: [
          { student_id: userId },
          ...(profile ? [{ helper_id: profile.id }] : []),
        ],
      },
    });
    if (helpSessions > 0) {
      out.push({
        code: 'HELP_SESSION_OPEN',
        message: 'You have a help session that has not finished yet.',
      });
    }
    const bookings = await this.prisma.booking.count({
      where: {
        status: { in: ['pending', 'confirmed'] },
        OR: [
          { student_id: userId },
          ...(profile ? [{ instructor_id: profile.id }] : []),
        ],
      },
    });
    if (bookings > 0) {
      out.push({
        code: 'BOOKING_OPEN',
        message: 'You have a tutoring booking that is still open.',
      });
    }
    const refunds = await this.prisma.refund.count({
      where: { status: 'pending', transaction: { user_id: userId } },
    });
    if (refunds > 0) {
      out.push({
        code: 'REFUND_PENDING',
        message: 'A refund to you is still being processed.',
      });
    }
    return out;
  }

  private blocked(blockers: DeletionBlocker[]): never {
    throw new ConflictException({
      code: PRIVACY_ERRORS.DELETION_BLOCKED,
      message: 'Your account can be deleted once these are finished.',
      blockers,
    });
  }

  /** Step 1: emails a code to the account's address. */
  async request(userId: string) {
    const blockers = await this.blockers(userId);
    if (blockers.length) this.blocked(blockers);
    const graceDays = this.settings.number('PRIVACY_DELETION_GRACE_DAYS');
    const issued = await this.codes.issue(userId, REQUEST_KIND.DELETION, {
      subject: 'Your code to delete your Axumia account',
      lead: 'Someone asked to delete your Axumia Learnings account. Enter this code to confirm:',
      footer: `After you confirm, you have ${graceDays} days to change your mind by signing in. If you did not ask for this, ignore this email and change your password.`,
    });
    return { expires_at: issued.expires_at };
  }

  /** Step 2: the code schedules the deletion and signs the account out everywhere. */
  async confirm(userId: string, code: string) {
    const blockers = await this.blockers(userId);
    if (blockers.length) this.blocked(blockers);
    const request = await this.codes.verify(
      userId,
      REQUEST_KIND.DELETION,
      code,
    );
    const now = new Date();
    const scheduledFor = new Date(
      now.getTime() + this.settings.number('PRIVACY_DELETION_GRACE_DAYS') * DAY,
    );
    const user = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id: userId },
        data: {
          deletion_requested_at: now,
          deletion_scheduled_for: scheduledFor,
        },
        select: { email: true },
      });
      await tx.privacyRequest.update({
        where: { id: request.id },
        data: { metadata: { scheduled_for: scheduledFor.toISOString() } },
      });
      await endAllSessions(tx, userId, 'deletion_requested');
      return updated;
    });
    await this.audit.record({
      action: 'privacy.deletion.scheduled',
      targetType: 'user',
      targetId: userId,
      metadata: { scheduled_for: scheduledFor.toISOString() },
    });
    await this.mail(
      user.email,
      'Your Axumia account will be deleted',
      `<p>Your Axumia Learnings account is set to be deleted on ${scheduledFor.toISOString().slice(0, 10)}.</p>` +
        '<p>To keep it, sign in before then and choose <b>Keep my account</b> in Settings, Privacy.</p>',
    );
    return { scheduled_for: scheduledFor };
  }

  /** Within the grace period, signing in and cancelling keeps the account. */
  async cancel(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { deletion_scheduled_for: true, age_status: true },
    });
    if (!user?.deletion_scheduled_for) {
      throw new BadRequestException('No deletion is scheduled');
    }
    if (user.age_status === 'minor_refused') {
      throw new BadRequestException(
        'A parent or guardian declined this account, so it cannot be kept.',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { deletion_requested_at: null, deletion_scheduled_for: null },
        select: { id: true },
      });
      await tx.privacyRequest.updateMany({
        where: {
          user_id: userId,
          kind: REQUEST_KIND.DELETION,
          status: 'confirmed',
        },
        data: { status: 'cancelled', completed_at: new Date() },
      });
    });
    await this.audit.record({
      action: 'privacy.deletion.cancelled',
      targetType: 'user',
      targetId: userId,
    });
    return { cancelled: true };
  }

  /** Daily job: erases accounts whose grace period has ended. */
  async eraseDue(now = new Date()) {
    const due = await this.prisma.user.findMany({
      where: { deletion_scheduled_for: { lte: now }, deleted_at: null },
      select: { id: true },
      take: 200,
    });
    let erased = 0;
    let postponed = 0;
    for (const { id } of due) {
      const blockers = await this.blockers(id);
      if (blockers.length) {
        // Money still moving: try again tomorrow rather than strand it.
        postponed++;
        this.logger.warn(
          `Deletion of ${id} postponed: ${blockers.map((b) => b.code).join(', ')}`,
        );
        continue;
      }
      try {
        await this.erase(id);
        erased++;
      } catch (err) {
        this.logger.error(`Could not erase ${id}: ${(err as Error).message}`);
      }
    }
    return { erased, postponed };
  }

  /** Anonymises one account. Exported through eraseDue; public for tests. */
  async erase(userId: string) {
    const profile = await this.prisma.instructorProfile.findUnique({
      where: { user_id: userId },
      select: { id: true, cover_image: true, profile_image: true },
    });
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { image: true, email: true },
    });
    const kyc = profile ? await this.kycVault.read(profile.id) : null;
    const objectKeys = [
      ...(kyc ? documentKeys(kyc) : []),
      profile?.cover_image,
      profile?.profile_image,
      user.image,
    ].filter((k): k is string => !!k && !/^https?:\/\//i.test(k));

    const paidPayouts = profile
      ? await this.prisma.payout.count({
          where: { instructor_id: profile.id, status: 'paid' },
        })
      : 0;
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      const where = { user_id: userId };
      // Sign-in methods and credentials
      await tx.account.deleteMany({ where });
      await tx.refreshToken.deleteMany({ where });
      await tx.passwordResetToken.deleteMany({ where });
      await tx.emailVerification.deleteMany({ where });
      await tx.mfaRecoveryCode.deleteMany({ where });
      await tx.userMfaFactor.deleteMany({ where });
      // Links, preferences and learning traces that only describe the person
      await tx.wishlist.deleteMany({ where });
      await tx.instructorFollow.deleteMany({ where });
      await tx.ltiUserLink.deleteMany({ where });
      await tx.ltiLaunchCode.deleteMany({ where });
      await tx.ltiDeepLinkRequest.deleteMany({ where });
      await tx.packageLaunch.deleteMany({ where });
      await tx.contentAccessLog.deleteMany({ where });
      await tx.xapiStatement.deleteMany({ where });
      await tx.guardianConsent.deleteMany({ where });
      await tx.notification.deleteMany({ where });
      await tx.leaderboardPreference.deleteMany({ where });
      await tx.notificationSetting.deleteMany({ where });
      await tx.pushDevice.deleteMany({ where });
      await tx.lessonNote.deleteMany({ where });
      // Phase A: the learner model goes with the account (answers cascade with their sessions)
      await tx.learningEvent.deleteMany({ where });
      await tx.skillMastery.deleteMany({ where });
      await tx.practiceSession.deleteMany({ where });
      // Phase D: phone, Telegram link and what was sent through them
      await tx.reachSetting.deleteMany({ where });
      await tx.channelPrompt.deleteMany({ where });
      await tx.examAttempt.deleteMany({ where });
      // Phase E: work and reviews written go; reviews others wrote of this work go with it
      await tx.peerReview.deleteMany({ where: { reviewer_id: userId } });
      await tx.assignmentSubmission.deleteMany({ where });
      await tx.studyGroupPost.deleteMany({ where });
      await tx.studyGroupMember.deleteMany({ where });
      await tx.liveClassAttendance.deleteMany({ where });
      await tx.cohortMember.deleteMany({ where });
      // Phase F: badges are revoked by deletion (their numbers stop verifying), profile and applications go
      await tx.badge.deleteMany({ where });
      await tx.skillsProfile.deleteMany({ where });
      await tx.jobApplication.deleteMany({ where });
      // Phase G: the organisation's sign-in link and directory record
      await tx.orgSsoLink.deleteMany({ where });
      await tx.orgScimUser.deleteMany({ where });
      // Phase H: experiment versions seen and course reminders
      await tx.experimentExposure.deleteMany({ where });
      await tx.learningNudge.deleteMany({ where });
      // Phase B: messages go with their conversations
      await tx.tutorConversation.deleteMany({ where });
      await tx.aiUsage.deleteMany({ where });
      // Private messages they sent lose their text; the other person sees that one was removed
      await tx.directMessage.updateMany({
        where: { sender_id: userId, removed_at: null },
        data: { body: '', removed_at: new Date(), removed_by: 'deleted' },
      });
      await tx.userBlock.deleteMany({
        where: { OR: [{ blocker_id: userId }, { blocked_id: userId }] },
      });
      await tx.directMessageReport.deleteMany({
        where: { reporter_id: userId },
      });
      // Organisations lose them as a member; the courses they were given go with the purchases
      await tx.orgMember.deleteMany({ where: { user_id: userId } });
      await tx.orgEnrollment.deleteMany({ where: { user_id: userId } });
      await tx.orgInvite.deleteMany({
        where: { email: user.email.trim().toLowerCase() },
      });
      await tx.newsletterSubscriber.deleteMany({
        where: { email: user.email.trim().toLowerCase() },
      });
      // Consent history stays as proof of what was agreed; the network details go.
      await tx.consentRecord.updateMany({
        where,
        data: { ip: null, user_agent: null },
      });

      if (profile) {
        await tx.instructorProfile.update({
          where: { id: profile.id },
          data: {
            bio: null,
            headline: null,
            cover_image: null,
            profile_image: null,
            skills: [],
            languages: [],
            experience_years: null,
            location: null,
            website_url: null,
            linkedin_url: null,
            twitter_url: null,
            youtube_url: null,
            is_active: false,
          },
        });
        await tx.availabilitySlot.deleteMany({
          where: { instructor_id: profile.id, is_booked: false },
        });
        if (paidPayouts > 0) {
          // Identity checks behind payouts are kept with the financial records.
          await tx.instructorKyc.updateMany({
            where: { profile_id: profile.id },
            data: {
              purge_after: new Date(
                now.getTime() +
                  this.settings.number('RETENTION_KYC_AFTER_PAYOUT_DAYS') * DAY,
              ),
            },
          });
        } else {
          await tx.instructorKyc.deleteMany({
            where: { profile_id: profile.id },
          });
        }
        await tx.course.updateMany({
          where: { instructor_id: profile.id, status: 'draft' },
          data: { status: 'archived' },
        });
      }

      await tx.user.update({
        where: { id: userId },
        data: {
          email: erasedEmail(userId),
          password_hash: null,
          first_name: null,
          last_name: null,
          image: null,
          birth_date: null,
          locale: null,
          time_zone: null,
          is_email_verified: false,
          status: 'deleted',
          deleted_at: now,
          deletion_scheduled_for: null,
          failed_login_count: 0,
          locked_until: null,
          token_version: { increment: 1 },
        },
        select: { id: true },
      });
      await tx.privacyRequest.updateMany({
        where: {
          user_id: userId,
          kind: REQUEST_KIND.DELETION,
          status: 'confirmed',
        },
        data: { status: 'completed', completed_at: now },
      });
      await tx.privacyRequest.deleteMany({
        where: { user_id: userId, status: { in: ['pending_code', 'expired'] } },
      });
      await this.audit.recordIn(tx, {
        action: 'privacy.deletion.completed',
        targetType: 'user',
        targetId: userId,
        metadata: { kept_kyc_for_payouts: paidPayouts > 0 },
      });
    });

    // Files last: a failure here leaves orphans for the clean-up, never a half-erased account.
    if (this.storage && paidPayouts === 0) {
      for (const key of objectKeys) {
        await this.storage
          .deleteObject('private', key)
          .catch(() => this.storage?.deleteObject('public', key))
          .catch((err: Error) =>
            this.logger.warn(`Could not delete a stored file: ${err.message}`),
          );
      }
    }
  }

  private async mail(to: string, subject: string, html: string) {
    try {
      await this.notifications.add(JOB_EMAIL, { to, subject, html });
    } catch (err) {
      this.logger.warn(`Could not queue an email: ${(err as Error).message}`);
    }
  }
}
