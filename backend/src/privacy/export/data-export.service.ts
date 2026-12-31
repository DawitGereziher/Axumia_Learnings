import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../identity/audit.service';
import {
  KycApplication,
  KycVaultService,
  maskIdentifier,
} from '../kyc/kyc-vault.service';
import { PrivacySettings } from '../privacy.settings';
import { PRIVACY_ERRORS, REQUEST_KIND } from '../privacy.constants';
import { ConsentService } from '../consent/consent.service';

const DAY = 86_400_000;
/** Rows per table in one export. Larger histories are summarised with a count. */
const ROW_CAP = 5000;

/** Columns that never leave the server, whatever table they are in. */
const SECRET_COLUMN =
  /(^|_)(hash|secret|salt|token|enc|encrypted|fingerprint)($|_)|^account_details$/i;

/** Removes credentials, hashes and encrypted blobs from a row, keeping everything else. */
export function scrubRow(
  row: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (SECRET_COLUMN.test(key)) continue;
    if (typeof value === 'bigint') out[key] = value.toString();
    else if (
      value !== null &&
      typeof value === 'object' &&
      !(value instanceof Date) &&
      typeof (value as { toFixed?: unknown }).toFixed === 'function'
    ) {
      // Prisma.Decimal
      out[key] = (value as { toString(): string }).toString();
    } else out[key] = value;
  }
  return out;
}

type Scope = 'user' | 'profile';
interface Source {
  /** Section name in the export */
  name: string;
  /** Prisma delegate name */
  model: string;
  field: string;
  scope: Scope;
}

const u = (name: string, model: string, field = 'user_id'): Source => ({
  name,
  model,
  field,
  scope: 'user',
});
const p = (name: string, model: string): Source => ({
  name,
  model,
  field: 'instructor_id',
  scope: 'profile',
});

/**
 * Every table that holds a person's data, keyed by the user id or by their instructor profile.
 * Sign-in secrets (refresh tokens, reset and verification tokens, MFA factors and recovery codes)
 * are left out on purpose: they are credentials, not information about the person.
 */
export const EXPORT_SOURCES: Source[] = [
  u('sign_in_providers', 'account'),
  u('course_purchases', 'coursePurchase'),
  u('certificates', 'certificate'),
  u('quiz_attempts', 'quizAttempt'),
  u('wishlist', 'wishlist'),
  u('instructors_followed', 'instructorFollow'),
  u('bookings', 'booking', 'student_id'),
  u('help_requests', 'helpRequest', 'student_id'),
  u('help_sessions', 'helpSession', 'student_id'),
  u('help_dispute_evidence', 'helpDisputeEvidence', 'uploaded_by'),
  u('transactions', 'transaction'),
  u('receipts', 'receipt'),
  u('coupon_redemptions', 'couponRedemption'),
  u('course_reviews', 'courseReview'),
  u('session_reviews', 'sessionReview', 'student_id'),
  u('review_comments', 'reviewComment'),
  u('review_helpful_votes', 'reviewHelpfulVote'),
  u('comment_helpful_votes', 'reviewCommentHelpfulVote'),
  u('review_reports', 'reviewReport', 'reporter_id'),
  u('lesson_questions', 'lessonQuestion'),
  u('lesson_answers', 'lessonAnswer'),
  u('badges', 'userBadge'),
  u('stats', 'userStats'),
  u('xp_log', 'xPLog'),
  u('leaderboard_preferences', 'leaderboardPreference'),
  u('learning_records_xapi', 'xapiStatement'),
  u('package_attempts', 'packageAttempt'),
  u('lti_links', 'ltiUserLink'),
  u('lti_enrollments', 'ltiEnrollment'),
  u('content_access_log', 'contentAccessLog'),
  u('consent_history', 'consentRecord'),
  u('guardian_requests', 'guardianConsent'),
  u('privacy_requests', 'privacyRequest'),
  u('notifications', 'notification'),
  u('notification_settings', 'notificationSetting'),
  // The registration token column is left out by the secret-column rule above
  u('push_devices', 'pushDevice'),
  u('lesson_notes', 'lessonNote'),
  // Phase A: every answer is in the event stream, so practice answers need no table of their own
  u('learning_events', 'learningEvent'),
  u('skill_mastery', 'skillMastery'),
  u('practice_sessions', 'practiceSession'),
  // Phase D: data saver, reminders, the SMS phone and the linked Telegram chat; codes are left
  // out by the secret-column rule
  u('reach_settings', 'reachSetting'),
  u('reminders_and_questions_sent', 'channelPrompt'),
  // Phase C: mock exam sittings with answers and scores
  u('mock_exams', 'examAttempt'),
  // Phase E: cohorts, class attendance, study groups and their posts, work and peer reviews
  u('cohorts_joined', 'cohortMember'),
  u('live_classes_attended', 'liveClassAttendance'),
  u('study_groups', 'studyGroupMember'),
  u('study_group_posts', 'studyGroupPost'),
  u('assignment_work', 'assignmentSubmission'),
  u('peer_reviews_written', 'peerReview', 'reviewer_id'),
  // Phase F: badges (signed credentials), the skills profile and job applications
  u('badges', 'badge'),
  u('skills_profile', 'skillsProfile'),
  u('job_applications', 'jobApplication'),
  // Phase G: organisation sign-in links and directory (SCIM) records
  u('organisation_sign_in_links', 'orgSsoLink'),
  u('organisation_directory_records', 'orgScimUser'),
  // Phase H: which version of an experiment the person saw, and course reminders sent
  u('experiments_seen', 'experimentExposure'),
  u('course_reminders', 'learningNudge'),
  // Phase B: tutor conversations (their messages follow below) and AI use per day
  u('tutor_conversations', 'tutorConversation'),
  u('ai_usage', 'aiUsage'),
  u('messages_sent', 'directMessage', 'sender_id'),
  u('blocked_people', 'userBlock', 'blocker_id'),
  u('message_reports', 'directMessageReport', 'reporter_id'),
  u('organisations', 'orgMember'),
  u('organisation_courses', 'orgEnrollment'),
  u('account_activity', 'auditLog', 'actor_id'),
  // As an instructor
  p('instructor_courses', 'course'),
  p('instructor_availability', 'availabilitySlot'),
  p('instructor_bookings', 'booking'),
  p('instructor_review_responses', 'instructorResponse'),
  p('instructor_payouts', 'payout'),
];

/**
 * The identity-check application with government numbers shown as their last four digits: an
 * export file is easily forwarded or left on a shared computer, and the full numbers add nothing
 * the person does not already have.
 */
export function maskedApplication(app: KycApplication | null) {
  if (!app) return null;
  return {
    ...app,
    id_number: app.id_number ? maskIdentifier(app.id_number) : null,
    fayda_fan_number: app.fayda_fan_number
      ? maskIdentifier(app.fayda_fan_number)
      : null,
    tin_number: app.tin_number ? maskIdentifier(app.tin_number) : null,
  };
}

type Delegate = {
  findMany(args: unknown): Promise<Record<string, unknown>[]>;
  count(args: unknown): Promise<number>;
};

/** Right of access and data portability (PDP 1321/2024; GDPR Art. 15 and 20). */
@Injectable()
export class DataExportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly kycVault: KycVaultService,
    private readonly consents: ConsentService,
    private readonly settings: PrivacySettings,
    private readonly audit: AuditService,
  ) {}

  private delegate(model: string): Delegate | undefined {
    return (this.prisma as unknown as Record<string, Delegate | undefined>)[
      model
    ];
  }

  async export(userId: string) {
    const recent = await this.prisma.privacyRequest.count({
      where: {
        user_id: userId,
        kind: REQUEST_KIND.EXPORT,
        created_at: { gte: new Date(Date.now() - DAY) },
      },
    });
    if (recent >= this.settings.number('PRIVACY_EXPORTS_PER_DAY')) {
      throw new HttpException(
        {
          code: PRIVACY_ERRORS.RATE_LIMITED,
          message:
            'You have downloaded your data several times today. Please try again tomorrow.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        first_name: true,
        last_name: true,
        role: true,
        image: true,
        is_email_verified: true,
        status: true,
        locale: true,
        time_zone: true,
        calendar: true,
        birth_date: true,
        age_status: true,
        created_at: true,
        updated_at: true,
        last_login_at: true,
        password_changed_at: true,
        deletion_scheduled_for: true,
        mfaFactor: { select: { confirmed_at: true } },
      },
    });
    const profile = await this.prisma.instructorProfile.findUnique({
      where: { user_id: userId },
    });

    const data: Record<string, unknown> = {};
    const truncated: Record<string, number> = {};
    for (const source of EXPORT_SOURCES) {
      const key = source.scope === 'user' ? userId : profile?.id;
      const delegate = this.delegate(source.model);
      if (!key || !delegate) continue;
      const where = { [source.field]: key };
      const rows = await delegate.findMany({ where, take: ROW_CAP });
      if (rows.length === 0) continue;
      data[source.name] = rows.map(scrubRow);
      if (rows.length === ROW_CAP) {
        truncated[source.name] = await delegate.count({ where });
      }
    }

    // Tutor messages hang off conversations
    const tutorMessages = await this.prisma.tutorMessage.findMany({
      where: { conversation: { user_id: userId } },
      take: ROW_CAP,
      orderBy: { created_at: 'asc' },
    });
    if (tutorMessages.length) data.tutor_messages = tutorMessages.map(scrubRow);

    // Lesson progress hangs off purchases
    const progress = await this.prisma.lessonProgress.findMany({
      where: { purchase: { user_id: userId } },
      take: ROW_CAP,
    });
    if (progress.length) data.lesson_progress = progress.map(scrubRow);

    // The newsletter list is keyed by email address, not by account (the token is left out).
    const newsletter = await this.prisma.newsletterSubscriber.findUnique({
      where: { email: user.email.trim().toLowerCase() },
      select: {
        email: true,
        consent_at: true,
        unsubscribed_at: true,
        source: true,
        created_at: true,
      },
    });
    if (newsletter) data.newsletter = [newsletter];

    const consents = await this.consents.current(userId);
    const kyc = profile
      ? maskedApplication(await this.kycVault.read(profile.id))
      : null;

    await this.prisma.privacyRequest.create({
      data: {
        user_id: userId,
        kind: REQUEST_KIND.EXPORT,
        status: 'completed',
        completed_at: new Date(),
        metadata: { sections: Object.keys(data).length },
      },
    });
    await this.audit.record({
      action: 'privacy.export',
      targetType: 'user',
      targetId: userId,
    });

    const { mfaFactor, ...account } = user;
    return {
      format: 'axumia-personal-data',
      format_version: 1,
      generated_at: new Date().toISOString(),
      about:
        'Everything Axumia Learnings holds about you. Passwords, sign-in tokens, two-step codes and full payout account numbers are left out.',
      account: {
        ...account,
        birth_date: account.birth_date
          ? account.birth_date.toISOString().slice(0, 10)
          : null,
        two_step_verification: mfaFactor?.confirmed_at ? 'on' : 'off',
      },
      current_consents: consents,
      instructor_profile: profile ? scrubRow(profile) : null,
      identity_check: kyc,
      ...(Object.keys(truncated).length
        ? { truncated_sections: truncated }
        : {}),
      data,
    };
  }
}
