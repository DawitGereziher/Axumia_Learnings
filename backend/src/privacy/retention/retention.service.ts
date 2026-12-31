import { Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { StorageService } from '../../storage/storage.service';
import { KycVaultService, documentKeys } from '../kyc/kyc-vault.service';
import { PrivacySettings } from '../privacy.settings';
import { AGE_STATUS, CONSENT_PURPOSE } from '../privacy.constants';

const DAY = 86_400_000;

export interface RetentionReport {
  access_logs: number;
  rate_limit_records: number;
  sessions: number;
  kyc_purged: number;
  guardian_links_expired: number;
  unapproved_minors_closed: number;
  stale_codes: number;
}

/**
 * Storage limitation (PDP 1321/2024; GDPR Art. 5(1)(e)). The periods are in
 * docs/privacy/RECORDS_OF_PROCESSING.md and can be changed with the RETENTION_* settings.
 * Financial records are not deleted here: the ledger must stay complete for the tax period.
 */
@Injectable()
export class RetentionService {
  private readonly logger = new Logger(RetentionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: PrivacySettings,
    private readonly kycVault: KycVaultService,
    @Optional() private readonly storage?: StorageService,
  ) {}

  private daysAgo(name: Parameters<PrivacySettings['number']>[0], now: Date) {
    return new Date(now.getTime() - this.settings.number(name) * DAY);
  }

  async run(now = new Date()): Promise<RetentionReport> {
    const accessLogs = await this.prisma.contentAccessLog.deleteMany({
      where: {
        created_at: { lt: this.daysAgo('RETENTION_ACCESS_LOG_DAYS', now) },
      },
    });
    const rateLimits = await this.prisma.rateLimitRecord.deleteMany({
      where: {
        created_at: { lt: this.daysAgo('RETENTION_RATE_LIMIT_DAYS', now) },
      },
    });
    const sessionCutoff = this.daysAgo('RETENTION_SESSION_DAYS', now);
    const sessions = await this.prisma.refreshToken.deleteMany({
      where: {
        OR: [
          { session_expires_at: { lt: sessionCutoff } },
          { revoked_at: { lt: sessionCutoff } },
        ],
      },
    });

    // Identity checks past their keep-until date: the rejected ones and those of closed accounts
    const dueKyc = await this.prisma.instructorKyc.findMany({
      where: { purge_after: { lte: now } },
      select: { profile_id: true },
      take: 500,
    });
    let kycPurged = 0;
    for (const { profile_id } of dueKyc) {
      const app = await this.kycVault.read(profile_id).catch(() => null);
      await this.prisma.instructorKyc.delete({ where: { profile_id } });
      kycPurged++;
      if (this.storage && app) {
        for (const key of documentKeys(app)) {
          if (/^https?:\/\//i.test(key)) continue;
          await this.storage
            .deleteObject('private', key)
            .catch((err: Error) =>
              this.logger.warn(`Could not delete a KYC file: ${err.message}`),
            );
        }
      }
    }

    const guardianExpired = await this.prisma.guardianConsent.updateMany({
      where: { status: 'pending', expires_at: { lt: now } },
      data: { status: 'expired' },
    });

    // Learners under the consent age whose guardian has not approved within the waiting period
    const waitStart = this.daysAgo('PRIVACY_GUARDIAN_WAIT_DAYS', now);
    const closed = await this.prisma.user.updateMany({
      where: {
        age_status: AGE_STATUS.MINOR_PENDING,
        deletion_scheduled_for: null,
        deleted_at: null,
        created_at: { lt: waitStart },
        guardianConsents: { none: { created_at: { gte: waitStart } } },
        consentRecords: {
          none: {
            purpose: CONSENT_PURPOSE.TERMS,
            recorded_at: { gte: waitStart },
          },
        },
      },
      data: { deletion_requested_at: now, deletion_scheduled_for: now },
    });

    const staleCodes = await this.prisma.privacyRequest.deleteMany({
      where: {
        status: { in: ['pending_code', 'expired'] },
        created_at: { lt: new Date(now.getTime() - DAY) },
      },
    });

    return {
      access_logs: accessLogs.count,
      rate_limit_records: rateLimits.count,
      sessions: sessions.count,
      kyc_purged: kycPurged,
      guardian_links_expired: guardianExpired.count,
      unapproved_minors_closed: closed.count,
      stale_codes: staleCodes.count,
    };
  }
}
