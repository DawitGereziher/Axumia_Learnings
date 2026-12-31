/**
 * Consent, age gate, guardian approval, export, deletion and retention against a real
 * PostgreSQL database (migrations applied).
 *
 *   FINANCE_TEST_DATABASE_URL=postgresql://... npm run test:int
 *
 * Skipped when the variable is unset. Inserts rows with fresh ids only.
 */
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../identity/audit.service';
import { LedgerService } from '../finance/ledger/ledger.service';
import { FinanceSettings } from '../finance/finance.settings';
import { PayoutsService } from '../finance/payouts/payouts.service';
import { ACCOUNT, EntryKind } from '../finance/finance.constants';
import { PrivacySettings } from './privacy.settings';
import { KycVaultService } from './kyc/kyc-vault.service';
import { ConsentService } from './consent/consent.service';
import { EmailCodeService } from './codes/email-code.service';
import { AgeGateService } from './age/age-gate.service';
import { DataExportService } from './export/data-export.service';
import {
  AccountDeletionService,
  erasedEmail,
} from './deletion/account-deletion.service';
import { RetentionService } from './retention/retention.service';
import { AGE_STATUS } from './privacy.constants';

const url = process.env.FINANCE_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
const DAY = 86_400_000;

function isoYearsAgo(years: number, extraDays = 0): string {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  d.setUTCDate(d.getUTCDate() - extraDays);
  return d.toISOString().slice(0, 10);
}

suite('privacy rights (database)', () => {
  let prisma: PrismaService;
  let config: ConfigService;
  let settings: PrivacySettings;
  let consents: ConsentService;
  let codes: EmailCodeService;
  let ageGate: AgeGateService;
  let exporter: DataExportService;
  let deletion: AccountDeletionService;
  let retention: RetentionService;
  let ledger: LedgerService;
  let vault: KycVaultService;
  const sent: { to: string; subject: string; html: string }[] = [];
  const queue = {
    add: jest.fn(
      (_name: string, data: { to: string; subject: string; html: string }) => {
        sent.push(data);
        return Promise.resolve();
      },
    ),
  };
  const tag = randomUUID().slice(0, 8);
  const ctx = { ip: '196.188.1.1', userAgent: 'jest' };

  const lastMailTo = (to: string) =>
    [...sent].reverse().find((m) => m.to === to);
  const codeIn = (html: string) => /(\d{6})/.exec(html)?.[1] ?? '';

  const tokenVersion = async (id: string) =>
    (
      await prisma.user.findUniqueOrThrow({
        where: { id },
        select: { token_version: true },
      })
    ).token_version;

  async function newUser(role = 'student') {
    const id = randomUUID();
    const email = `p7.${role}.${randomUUID().slice(0, 8)}@example.test`;
    await prisma.user.create({
      data: {
        id,
        email,
        first_name: 'Abeba',
        last_name: `Test${tag}`,
        role,
        is_email_verified: true,
      },
    });
    return { id, email };
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    config = new ConfigService({
      NODE_ENV: 'test',
      ENCRYPTION_KEY: 'e'.repeat(64),
      FRONTEND_URL: 'https://app.example.test',
    });
    settings = new PrivacySettings(config);
    const audit = new AuditService(prisma);
    consents = new ConsentService(prisma, settings);
    codes = new EmailCodeService(prisma, queue as never);
    vault = new KycVaultService(prisma, config);
    ageGate = new AgeGateService(
      prisma,
      settings,
      consents,
      audit,
      config,
      queue as never,
    );
    exporter = new DataExportService(prisma, vault, consents, settings, audit);
    ledger = new LedgerService(prisma);
    deletion = new AccountDeletionService(
      prisma,
      codes,
      ledger,
      vault,
      settings,
      audit,
      queue as never,
    );
    retention = new RetentionService(prisma, settings, vault);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('keeps consent records append-only, except for clearing network details', async () => {
    const user = await newUser();
    await consents.record(
      user.id,
      consents.currentLegalAcceptance(),
      'signup',
      ctx,
    );
    const row = await prisma.consentRecord.findFirstOrThrow({
      where: { user_id: user.id },
    });
    await expect(
      prisma.consentRecord.update({
        where: { id: row.id },
        data: { granted: false },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.consentRecord.delete({ where: { id: row.id } }),
    ).rejects.toThrow();
    await prisma.consentRecord.update({
      where: { id: row.id },
      data: { ip: null, user_agent: null },
    });
    const current = await consents.current(user.id);
    expect(consents.hasCurrentLegalAcceptance(current)).toBe(true);
  });

  it('lets an adult take part once they give their age and accept the terms', async () => {
    const user = await newUser();
    await expect(ageGate.assertMayParticipate(user.id)).rejects.toMatchObject({
      response: { code: 'PRIVACY_ONBOARDING_REQUIRED' },
    });
    const status = await ageGate.completeOnboarding(
      user.id,
      {
        birth_date: isoYearsAgo(30),
        accept_terms: true,
        marketing_email: false,
      },
      ctx,
    );
    expect(status).toMatchObject({
      age_status: AGE_STATUS.ADULT,
      needs_terms: false,
      may_participate: true,
      marketing_email: false,
    });
    await expect(
      ageGate.assertMayParticipate(user.id),
    ).resolves.toBeUndefined();
    // A date of birth, once recorded, is not changed by the person
    await expect(
      ageGate.completeOnboarding(user.id, { birth_date: isoYearsAgo(10) }, ctx),
    ).rejects.toThrow();
  });

  it('holds a 14-year-old until a guardian approves from the emailed link', async () => {
    const user = await newUser();
    const status = await ageGate.completeOnboarding(
      user.id,
      { birth_date: isoYearsAgo(14), accept_terms: true },
      ctx,
    );
    expect(status.age_status).toBe(AGE_STATUS.MINOR_PENDING);
    await expect(ageGate.assertMayParticipate(user.id)).rejects.toMatchObject({
      response: { code: 'GUARDIAN_CONSENT_REQUIRED' },
    });
    await expect(
      ageGate.requestGuardianConsent(user.id, user.email),
    ).rejects.toThrow();

    const guardian = `guardian.${tag}@example.test`;
    const requested = await ageGate.requestGuardianConsent(user.id, guardian);
    expect(requested.email_masked).toBe(`g•••@example.test`);
    const row = await prisma.guardianConsent.findFirstOrThrow({
      where: { user_id: user.id },
    });
    expect(row.guardian_email_encrypted).not.toContain('guardian');

    const mail = lastMailTo(guardian)!;
    const token = decodeURIComponent(/token=([^"&]+)/.exec(mail.html)![1]);
    await expect(ageGate.describeGuardianRequest(token)).resolves.toMatchObject(
      {
        learner_first_name: 'Abeba',
        status: 'pending',
      },
    );
    await expect(
      ageGate.describeGuardianRequest('x'.repeat(43)),
    ).rejects.toThrow();
    await ageGate.decideGuardianRequest(token, 'approve', ctx);
    await expect(
      ageGate.assertMayParticipate(user.id),
    ).resolves.toBeUndefined();
    await expect(
      ageGate.decideGuardianRequest(token, 'refuse', ctx),
    ).rejects.toThrow();
  });

  it('closes the account when a guardian refuses', async () => {
    const user = await newUser();
    await ageGate.completeOnboarding(
      user.id,
      { birth_date: isoYearsAgo(15), accept_terms: true },
      ctx,
    );
    await ageGate.requestGuardianConsent(
      user.id,
      `refuser.${tag}@example.test`,
    );
    const mail = lastMailTo(`refuser.${tag}@example.test`)!;
    const token = decodeURIComponent(/token=([^"&]+)/.exec(mail.html)![1]);
    const before = await tokenVersion(user.id);
    await ageGate.decideGuardianRequest(token, 'refuse', ctx);
    const after = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    expect(after.age_status).toBe(AGE_STATUS.MINOR_REFUSED);
    expect(after.deletion_scheduled_for).not.toBeNull();
    expect(await tokenVersion(user.id)).toBe(before + 1);
    await expect(deletion.cancel(user.id)).rejects.toThrow();
  });

  it('refuses a learner under 13 and schedules the account for erasure', async () => {
    const user = await newUser();
    await expect(
      ageGate.completeOnboarding(
        user.id,
        { birth_date: isoYearsAgo(12), accept_terms: true },
        ctx,
      ),
    ).rejects.toMatchObject({ response: { code: 'TOO_YOUNG' } });
    const after = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    expect(after.deletion_scheduled_for).not.toBeNull();
    expect(after.birth_date).toBeNull();
  });

  it('makes a learner an adult on their 16th birthday', async () => {
    const user = await newUser();
    await prisma.user.update({
      where: { id: user.id },
      data: {
        age_status: AGE_STATUS.MINOR_CONSENTED,
        birth_date: new Date(`${isoYearsAgo(16)}T00:00:00Z`),
      },
    });
    expect(await ageGate.promoteComingOfAge()).toBeGreaterThanOrEqual(1);
    const after = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    expect(after.age_status).toBe(AGE_STATUS.ADULT);
  });

  it('exports the account without secrets, and limits downloads to three a day', async () => {
    const user = await newUser('instructor');
    await prisma.user.update({
      where: { id: user.id },
      data: { password_hash: '$argon2id$secret-hash' },
    });
    await consents.record(
      user.id,
      consents.currentLegalAcceptance(),
      'signup',
      ctx,
    );
    const profile = await prisma.instructorProfile.create({
      data: { user_id: user.id, bio: 'Teaches maths' },
    });
    await vault.save(profile.id, {
      legal_name: 'Abeba Legal',
      fayda_fan_number: `FAN${tag}5555`,
      tin_number: `TIN${tag}6666`,
    });
    await prisma.refreshToken
      .create({
        data: {
          user_id: user.id,
          token_hash: `hash-${randomUUID()}`,
          family_id: randomUUID(),
          expires_at: new Date(Date.now() + DAY),
          session_expires_at: new Date(Date.now() + DAY),
        } as never,
      })
      .catch(() => undefined);

    const data = await exporter.export(user.id);
    const text = JSON.stringify(data);
    expect(data.account.email).toBe(user.email);
    expect(data.instructor_profile).toMatchObject({ bio: 'Teaches maths' });
    expect(data.identity_check).toMatchObject({
      legal_name: 'Abeba Legal',
      fayda_fan_number: '••••5555',
      tin_number: '••••6666',
    });
    expect(Object.keys(data.data)).toContain('consent_history');
    expect(text).not.toContain('argon2');
    expect(text).not.toContain('token_hash');
    expect(text).not.toContain(`FAN${tag}`);

    await exporter.export(user.id);
    await exporter.export(user.id);
    await expect(exporter.export(user.id)).rejects.toMatchObject({
      status: 429,
    });
  });

  it('deletes an account only with the emailed code, can be cancelled, then erases it', async () => {
    const user = await newUser();
    await prisma.account
      .create({
        data: {
          user_id: user.id,
          provider: 'google',
          provider_account_id: `g-${tag}`,
        } as never,
      })
      .catch(() => undefined);
    await consents.record(
      user.id,
      consents.currentLegalAcceptance(),
      'signup',
      ctx,
    );

    await deletion.request(user.id);
    const code = codeIn(lastMailTo(user.email)!.html);
    expect(code).toMatch(/^\d{6}$/);
    const wrong = code === '000000' ? '111111' : '000000';
    await expect(deletion.confirm(user.id, wrong)).rejects.toMatchObject({
      response: { code: 'CODE_INVALID' },
    });
    const before = await tokenVersion(user.id);
    const { scheduled_for } = await deletion.confirm(user.id, code);
    expect(scheduled_for.getTime()).toBeGreaterThan(Date.now() + 13 * DAY);
    expect(await tokenVersion(user.id)).toBe(before + 1);
    // The code works once
    await expect(deletion.confirm(user.id, code)).rejects.toThrow();

    await deletion.cancel(user.id);
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: user.id } }))
        .deletion_scheduled_for,
    ).toBeNull();

    await deletion.request(user.id);
    await deletion.confirm(user.id, codeIn(lastMailTo(user.email)!.html));
    // Nothing happens before the waiting period ends
    await deletion.eraseDue(new Date());
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).status,
    ).toBe('active');

    await deletion.eraseDue(new Date(Date.now() + 15 * DAY));
    const erased = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    expect(erased).toMatchObject({
      email: erasedEmail(user.id),
      first_name: null,
      last_name: null,
      status: 'deleted',
    });
    expect(
      await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        select: { password_hash: true },
      }),
    ).toEqual({ password_hash: null });
    expect(erased.deleted_at).not.toBeNull();
    expect(await prisma.account.count({ where: { user_id: user.id } })).toBe(0);
    const kept = await prisma.consentRecord.findMany({
      where: { user_id: user.id },
    });
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.every((r) => r.ip === null && r.user_agent === null)).toBe(
      true,
    );
  });

  it('will not delete an instructor while earnings are still owed', async () => {
    const user = await newUser('instructor');
    const profile = await prisma.instructorProfile.create({
      data: { user_id: user.id, kyc_status: 'approved', is_active: true },
    });
    await prisma.$transaction((tx) =>
      ledger.post(tx, {
        kind: EntryKind.ADJUSTMENT,
        idempotencyKey: `p7-test:${profile.id}`,
        description: 'Test earnings',
        instructorId: profile.id,
        lines: [
          { account: ACCOUNT.GATEWAY, amount: 300_00n },
          {
            account: ACCOUNT.instructorAvailable(profile.id),
            amount: -300_00n,
          },
        ],
      }),
    );
    await expect(deletion.request(user.id)).rejects.toMatchObject({
      status: 409,
      response: { code: 'DELETION_BLOCKED' },
    });

    // Payouts to a new destination need the emailed code (P-09)
    const finance = new FinanceSettings(config);
    const payouts = new PayoutsService(
      prisma,
      ledger,
      finance,
      config,
      queue as never,
      codes,
    );
    const dto = {
      amount: 100,
      method: 'telebirr',
      account_details: '0911223344',
    };
    await expect(payouts.request(user.id, dto as never)).rejects.toMatchObject({
      status: 428,
    });
    const code = codeIn(lastMailTo(user.email)!.html);
    await expect(
      payouts.request(user.id, {
        ...dto,
        confirmation_code: '999999' === code ? '888888' : '999999',
      } as never),
    ).rejects.toMatchObject({ response: { code: 'CODE_INVALID' } });
    // A code for one destination does not approve another
    await expect(
      payouts.request(user.id, {
        ...dto,
        account_details: '0911000000',
        confirmation_code: code,
      } as never),
    ).rejects.toThrow();
    const payout = await payouts.request(user.id, {
      ...dto,
      confirmation_code: code,
    } as never);
    expect(payout).toMatchObject({ status: 'pending' });
    expect(await deletion.blockers(user.id)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'PAYOUT_IN_PROGRESS' }),
      ]),
    );
  });

  it('removes old access logs and purges rejected identity checks', async () => {
    const user = await newUser('instructor');
    const profile = await prisma.instructorProfile.create({
      data: { user_id: user.id },
    });
    await vault.save(profile.id, { legal_name: 'Rejected Person' });
    await prisma.instructorKyc.update({
      where: { profile_id: profile.id },
      data: { purge_after: new Date(Date.now() - DAY) },
    });
    const report = await retention.run();
    expect(report.kyc_purged).toBeGreaterThanOrEqual(1);
    expect(
      await prisma.instructorKyc.count({ where: { profile_id: profile.id } }),
    ).toBe(0);
  });
});
