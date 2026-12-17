import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  HttpException,
  HttpStatus,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { PrismaService } from '../../prisma/prisma.service';
import { PayoutStatus } from '../../common/enums';
import {
  FieldCipher,
  resolveEncryptionKey,
} from '../../common/crypto/field-cipher';
import {
  QUEUE_NOTIFICATIONS,
  JOB_EMAIL,
  JOB_PAYOUT_PROCESSED,
} from '../../queue/queue.constants';
import { ACCOUNT, EntryKind } from '../finance.constants';
import { FinanceSettings } from '../finance.settings';
import { LedgerService } from '../ledger/ledger.service';
import { fromMinor, minorToNumber, percentOf, toMinor } from '../money';
import { normaliseDestination } from './payout-destination';
import { Prisma } from '@prisma/client';
import { EmailCodeService } from '../../privacy/codes/email-code.service';
import { REQUEST_KIND } from '../../privacy/privacy.constants';
import { NotificationsInboxService } from '../../notifications/inbox/notifications-inbox.service';

export type PayoutDecision = 'processing' | 'paid' | 'failed' | 'rejected';

const TRANSITIONS: Record<string, PayoutDecision[]> = {
  [PayoutStatus.PENDING]: ['processing', 'paid', 'failed', 'rejected'],
  [PayoutStatus.PROCESSING]: ['paid', 'failed'],
};

/**
 * Instructor payouts. A request locks the instructor's balance (advisory lock), checks the
 * ledger, creates the payout and moves the money out of "available" in one transaction, so
 * parallel requests cannot overdraw. Destinations are encrypted; responses show a mask only.
 */
@Injectable()
export class PayoutsService {
  private readonly logger = new Logger(PayoutsService.name);
  private readonly cipher: FieldCipher;

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly settings: FinanceSettings,
    config: ConfigService,
    @InjectQueue(QUEUE_NOTIFICATIONS) private readonly notifications: Queue,
    /** Absent only in command-line tools, which never request payouts */
    @Optional() private readonly codes?: EmailCodeService,
    /** In-app inbox entries next to the payout emails; absent in command-line tools */
    @Optional() private readonly inbox?: NotificationsInboxService,
  ) {
    this.cipher = new FieldCipher(
      resolveEncryptionKey({
        NODE_ENV: config.get<string>('NODE_ENV'),
        ENCRYPTION_KEY: config.get<string>('ENCRYPTION_KEY'),
      }),
      'payout-destination',
    );
  }

  async request(
    instructorUserId: string,
    dto: {
      amount: number;
      method: string;
      account_details: string;
      confirmation_code?: string;
    },
  ) {
    const profile = await this.prisma.instructorProfile.findUnique({
      where: { user_id: instructorUserId },
      include: { user: { select: { email: true } } },
    });
    if (!profile) throw new ForbiddenException('Instructor profile not found');
    if (profile.kyc_status !== 'approved') {
      throw new ForbiddenException(
        'Identity verification must be approved before payouts',
      );
    }

    let amount: bigint;
    try {
      amount = toMinor(dto.amount);
    } catch {
      throw new BadRequestException('Enter a valid payout amount');
    }
    const minimum = toMinor(this.settings.number('PAYOUT_MIN_AMOUNT'));
    if (amount <= 0n || amount < minimum) {
      throw new BadRequestException(
        `The smallest payout is ${fromMinor(minimum)} ETB`,
      );
    }
    const destination = normaliseDestination(dto.method, dto.account_details);
    const fingerprint = this.cipher.fingerprint(
      `${destination.method}:${destination.value}`,
    );
    await this.confirmDestination(
      instructorUserId,
      profile.id,
      fingerprint,
      destination.masked,
      dto.confirmation_code,
    );
    const withholding = percentOf(
      amount,
      this.settings.number('PAYOUT_WITHHOLDING_PERCENT'),
    );

    const { payout, newDestination } = await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'payout:' + profile.id}, 0))`;
        const balances = await this.ledger.instructorBalances(profile.id, tx);
        if (amount > balances.available) {
          throw new BadRequestException(
            `Requested amount (${fromMinor(amount)} ETB) exceeds available balance (${fromMinor(
              balances.available > 0n ? balances.available : 0n,
            )} ETB)`,
          );
        }
        const previous = await tx.payout.findFirst({
          where: {
            instructor_id: profile.id,
            destination_fingerprint: { not: null },
          },
          orderBy: { created_at: 'desc' },
          select: { destination_fingerprint: true },
        });
        const created = await tx.payout.create({
          data: {
            instructor_id: profile.id,
            amount: fromMinor(amount),
            net_amount: fromMinor(amount - withholding),
            withholding_amount: fromMinor(withholding),
            currency: 'ETB',
            status: PayoutStatus.PENDING,
            method: destination.method,
            destination_encrypted: this.cipher.encrypt(destination.value),
            destination_masked: destination.masked,
            destination_fingerprint: fingerprint,
          },
        });
        await this.ledger.post(tx, {
          kind: EntryKind.PAYOUT_REQUEST,
          idempotencyKey: `payout:${created.id}:request`,
          description: `Payout requested to ${destination.masked}`,
          payoutId: created.id,
          instructorId: profile.id,
          createdBy: instructorUserId,
          lines: [
            { account: ACCOUNT.instructorAvailable(profile.id), amount },
            {
              account: ACCOUNT.payoutInFlight(profile.id),
              amount: -(amount - withholding),
            },
            { account: ACCOUNT.WITHHOLDING_TAX, amount: -withholding },
          ],
        });
        return {
          payout: created,
          newDestination:
            !!previous && previous.destination_fingerprint !== fingerprint,
        };
      },
    );

    await this.notify(
      profile.user.email,
      newDestination
        ? {
            subject: 'New payout destination used on Axumia',
            html: `<p>A payout of <strong>${fromMinor(amount)} ETB</strong> was requested to <strong>${destination.masked}</strong>, which is different from your previous payout.</p><p>If this wasn't you, change your password and contact support straight away.</p>`,
          }
        : {
            subject: 'Payout request received',
            html: `<p>We received your payout request of <strong>${fromMinor(amount)} ETB</strong> to <strong>${destination.masked}</strong>.</p>`,
          },
    );
    return this.present(payout);
  }

  /**
   * Money goes only to a destination the instructor has been paid to before, or to one they
   * confirm with a code sent to their email (rest of P-09). Without a code, this sends one and
   * answers 428 DESTINATION_CONFIRMATION_REQUIRED, so the app can ask for it.
   */
  private async confirmDestination(
    userId: string,
    instructorId: string,
    fingerprint: string,
    masked: string,
    code: string | undefined,
  ) {
    if (!this.codes) return;
    const known = await this.prisma.payout.count({
      where: {
        instructor_id: instructorId,
        destination_fingerprint: fingerprint,
        status: PayoutStatus.PAID,
      },
    });
    if (known > 0) return;
    const sameDestination = (metadata: Prisma.JsonValue) =>
      !!metadata &&
      typeof metadata === 'object' &&
      (metadata as Record<string, unknown>).fingerprint === fingerprint;
    if (code) {
      await this.codes.verify(
        userId,
        REQUEST_KIND.PAYOUT_DESTINATION,
        code,
        sameDestination,
      );
      return;
    }
    const sent = await this.codes.issue(
      userId,
      REQUEST_KIND.PAYOUT_DESTINATION,
      {
        subject: 'Confirm your new payout destination',
        lead: `Enter this code to send payouts to ${masked} on Axumia:`,
      },
      { fingerprint },
    );
    throw new HttpException(
      {
        code: 'DESTINATION_CONFIRMATION_REQUIRED',
        message: `This destination hasn't been paid to before. We emailed you a code to confirm ${masked}.`,
        expires_at: sent.expires_at,
      },
      HttpStatus.PRECONDITION_REQUIRED,
    );
  }

  /** Admin decisions. Failing or rejecting returns the money to the instructor's available balance. */
  async decide(
    payoutId: string,
    decision: PayoutDecision,
    adminUserId: string,
    notes?: string,
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "payouts" WHERE "id" = ${payoutId}::uuid FOR UPDATE`;
      const payout = await tx.payout.findUnique({ where: { id: payoutId } });
      if (!payout) throw new NotFoundException('Payout not found');
      const allowed = TRANSITIONS[payout.status] ?? [];
      if (!allowed.includes(decision)) {
        throw new ConflictException(
          `A ${payout.status} payout cannot become ${decision}`,
        );
      }
      const amount = toMinor(payout.amount.toString());
      const net = toMinor((payout.net_amount ?? payout.amount).toString());
      const withholding = toMinor(payout.withholding_amount.toString());
      const requested = await this.ledger.hasEntry(
        `payout:${payout.id}:request`,
        tx,
      );

      if (decision === 'paid' && requested) {
        await this.ledger.post(tx, {
          kind: EntryKind.PAYOUT_PAID,
          idempotencyKey: `payout:${payout.id}:paid`,
          description: `Payout sent to ${payout.destination_masked ?? payout.method}`,
          payoutId: payout.id,
          instructorId: payout.instructor_id,
          createdBy: adminUserId,
          lines: [
            {
              account: ACCOUNT.payoutInFlight(payout.instructor_id),
              amount: net,
            },
            { account: ACCOUNT.GATEWAY, amount: -net },
          ],
        });
      }
      if ((decision === 'failed' || decision === 'rejected') && requested) {
        await this.ledger.post(tx, {
          kind: EntryKind.PAYOUT_REVERSAL,
          idempotencyKey: `payout:${payout.id}:reversed`,
          description: `Payout ${decision}; amount returned to available balance`,
          payoutId: payout.id,
          instructorId: payout.instructor_id,
          createdBy: adminUserId,
          lines: [
            {
              account: ACCOUNT.payoutInFlight(payout.instructor_id),
              amount: net,
            },
            { account: ACCOUNT.WITHHOLDING_TAX, amount: withholding },
            {
              account: ACCOUNT.instructorAvailable(payout.instructor_id),
              amount: -amount,
            },
          ],
        });
      }
      return tx.payout.update({
        where: { id: payout.id },
        data: {
          status: decision,
          reviewed_by: adminUserId,
          reviewed_at: new Date(),
          paid_at: decision === 'paid' ? new Date() : undefined,
          notes: notes?.slice(0, 1000) ?? undefined,
          failure_reason:
            decision === 'failed' || decision === 'rejected'
              ? (notes?.slice(0, 500) ?? decision)
              : null,
        },
      });
    });

    if (
      decision === 'paid' ||
      decision === 'failed' ||
      decision === 'rejected'
    ) {
      const user = await this.instructorUser(result.instructor_id);
      if (user?.email) {
        const amount = fromMinor(
          toMinor((result.net_amount ?? result.amount).toString()),
        );
        if (decision === 'paid') {
          // The notifications worker renders this one (payout email, plus SMS when a phone is given).
          await this.enqueue(JOB_PAYOUT_PROCESSED, {
            email: user.email,
            amount,
            currency: 'ETB',
          });
        } else {
          await this.notify(user.email, {
            subject: 'Your payout could not be sent',
            html: `<p>Your payout of <strong>${amount} ETB</strong> was ${decision}. The amount is back in your available balance.</p>${notes ? `<p>Reason: ${escapeHtml(notes)}</p>` : ''}`,
          });
        }
        await this.inbox?.notify(
          user.id,
          decision === 'paid'
            ? {
                type: 'payout_processed',
                title: 'Payout sent',
                body: `Your payout of ${amount} ETB has been sent.`,
                link: '/instructor/payouts',
              }
            : {
                type: 'payout_failed',
                title: 'Your payout could not be sent',
                body: `Your payout of ${amount} ETB was ${decision}. The amount is back in your available balance.${notes ? ` Reason: ${notes.slice(0, 500)}` : ''}`,
                link: '/instructor/payouts',
              },
        );
      }
    }
    return this.present(result);
  }

  /** Full destination for the admin who sends the money (route is MFA-gated and audited). */
  async revealDestination(payoutId: string) {
    const payout = await this.prisma.payout.findUnique({
      where: { id: payoutId },
    });
    if (!payout) throw new NotFoundException('Payout not found');
    const destination = payout.destination_encrypted
      ? this.cipher.decrypt(payout.destination_encrypted)
      : payout.account_details;
    return { id: payout.id, method: payout.method, destination };
  }

  async listForAdmin(status?: string) {
    const payouts = await this.prisma.payout.findMany({
      where: status ? { status } : undefined,
      orderBy: { created_at: 'asc' },
      take: 500,
    });
    return payouts.map((p) => this.present(p));
  }

  async listForInstructor(instructorId: string) {
    const payouts = await this.prisma.payout.findMany({
      where: { instructor_id: instructorId },
      orderBy: { created_at: 'desc' },
      take: 200,
    });
    return payouts.map((p) => this.present(p));
  }

  /** Encrypt a legacy plain-text destination (used by the backfill script). */
  sealLegacyDestination(method: string, details: string) {
    let value = details.trim();
    let masked = `${method} ••••${value.replace(/\D/g, '').slice(-4)}`;
    try {
      const normalised = normaliseDestination(method, details);
      value = normalised.value;
      masked = normalised.masked;
    } catch {
      // Keep the text as it was; it is still encrypted and masked.
    }
    return {
      destination_encrypted: this.cipher.encrypt(value),
      destination_masked: masked,
      destination_fingerprint: this.cipher.fingerprint(`${method}:${value}`),
    };
  }

  /** API shape: never the encrypted value or legacy plain text. */
  present<
    T extends {
      destination_encrypted?: string | null;
      destination_fingerprint?: string | null;
      account_details?: string | null;
      destination_masked?: string | null;
      method: string;
    },
  >(payout: T) {
    const {
      destination_encrypted,
      destination_fingerprint,
      account_details,
      ...rest
    } = payout;
    void destination_encrypted;
    void destination_fingerprint;
    const legacyMask = account_details
      ? `${payout.method} ••••${account_details.replace(/\D/g, '').slice(-4)}`
      : null;
    return {
      ...rest,
      destination_masked: payout.destination_masked ?? legacyMask,
      // Older clients display this field; it now carries the mask only.
      account_details: payout.destination_masked ?? legacyMask,
    };
  }

  summary(balances: { held: bigint; available: bigint; inFlight: bigint }) {
    return {
      heldBalance: minorToNumber(balances.held),
      availableBalance: minorToNumber(
        balances.available > 0n ? balances.available : 0n,
      ),
      owedToPlatform: minorToNumber(
        balances.available < 0n ? -balances.available : 0n,
      ),
      totalPendingPayouts: minorToNumber(balances.inFlight),
    };
  }

  private async instructorUser(instructorId: string) {
    const profile = await this.prisma.instructorProfile.findUnique({
      where: { id: instructorId },
      select: { user: { select: { id: true, email: true } } },
    });
    return profile?.user ?? null;
  }

  private async notify(
    email: string | null | undefined,
    message: { subject: string; html: string },
  ) {
    if (!email) return;
    await this.enqueue(JOB_EMAIL, { to: email, ...message });
  }

  /** A notification that cannot be queued is logged; it never undoes the payout decision. */
  private async enqueue(job: string, data: Record<string, unknown>) {
    try {
      await this.notifications.add(job, data);
    } catch (err) {
      this.logger.warn(
        `Could not queue payout email: ${(err as Error).message}`,
      );
    }
  }
}

function escapeHtml(text: string): string {
  return text.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  );
}
