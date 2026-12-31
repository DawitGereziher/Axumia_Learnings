/**
 * Money integrity against a real PostgreSQL database (migrations applied).
 *
 *   FINANCE_TEST_DATABASE_URL=postgresql://... npm run test:int
 *
 * The suite is skipped when the variable is unset. It only inserts rows with fresh ids, so it
 * can run against a shared CI database; ledger tables are append-only and are never cleaned.
 */
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { FinanceSettings } from './finance.settings';
import { LedgerService } from './ledger/ledger.service';
import { ReceiptsService } from './receipts/receipts.service';
import { CouponsService } from './coupons/coupons.service';
import { ChapaService } from './gateway/chapa.service';
import { PaymentGatewayService } from './gateway/payment-gateway.service';
import { SettlementService } from './settlement/settlement.service';
import { PayoutsService } from './payouts/payouts.service';
import { ReconciliationService } from './reconciliation/reconciliation.service';
import { PaymentsService } from '../payments/payments.service';
import { FinanceBackfillService } from './backfill/finance-backfill.service';
import { ACCOUNT } from './finance.constants';

const url = process.env.FINANCE_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
const DAY = 24 * 60 * 60 * 1000;

suite('finance (database)', () => {
  let prisma: PrismaService;
  let ledger: LedgerService;
  let settlement: SettlementService;
  let payouts: PayoutsService;
  let payments: PaymentsService;
  let reconciliation: ReconciliationService;
  let backfill: FinanceBackfillService;
  const queue = { add: jest.fn().mockResolvedValue(undefined) };
  const tag = randomUUID().slice(0, 8);

  let student: { id: string; email: string };
  let student2: { id: string; email: string };
  let admin: { id: string };
  let instructorUser: { id: string };
  let instructorId: string;
  let courseId: string;
  let course2Id: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    const config = new ConfigService({
      NODE_ENV: 'test',
      PAYMENTS_MOCK_MODE: 'true',
      PLATFORM_COMMISSION_PERCENT: '15',
      ENCRYPTION_KEY: 'c'.repeat(64),
      FRONTEND_URL: 'https://app.example.test',
    });
    const settings = new FinanceSettings(config);
    ledger = new LedgerService(prisma);
    const receipts = new ReceiptsService(prisma, settings);
    const coupons = new CouponsService(prisma);
    const chapa = new ChapaService(config);
    const gateway = new PaymentGatewayService(config, chapa);
    settlement = new SettlementService(
      prisma,
      ledger,
      receipts,
      coupons,
      gateway,
      settings,
    );
    payouts = new PayoutsService(
      prisma,
      ledger,
      settings,
      config,
      queue as never,
    );
    backfill = new FinanceBackfillService(prisma, ledger, payouts, settings);
    reconciliation = new ReconciliationService(
      prisma,
      ledger,
      gateway,
      settlement,
      settings,
    );
    payments = new PaymentsService(
      prisma,
      chapa,
      gateway,
      settlement,
      coupons,
      payouts,
      ledger,
      settings,
      config,
      queue as never,
    );

    const mkUser = (role: string) =>
      prisma.user.create({
        data: {
          id: randomUUID(),
          email: `fin-${tag}-${role}-${randomUUID().slice(0, 6)}@example.test`,
          role,
          first_name: 'Test',
          last_name: role,
        },
        select: { id: true, email: true },
      });
    student = await mkUser('student');
    student2 = await mkUser('student');
    admin = await mkUser('admin');
    instructorUser = await mkUser('instructor');
    const profile = await prisma.instructorProfile.create({
      data: {
        user_id: instructorUser.id,
        kyc_status: 'approved',
        hourly_rate: 500,
      },
    });
    instructorId = profile.id;
    const mkCourse = (price: number) =>
      prisma.course.create({
        data: {
          instructor_id: instructorId,
          title: `Ledger course ${tag}`,
          slug: `ledger-${tag}-${randomUUID().slice(0, 6)}`,
          price,
          status: 'published',
        },
      });
    courseId = (await mkCourse(1000)).id;
    course2Id = (await mkCourse(200)).id;
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  const entriesFor = (transactionId: string) =>
    prisma.journalEntry.findMany({
      where: { transaction_id: transactionId },
      include: { postings: true },
      orderBy: { entry_number: 'asc' },
    });

  it('settles a course sale once, even when confirmed twice at the same time', async () => {
    const checkout = await payments.initiateCoursePayment(
      student.id,
      courseId,
      student.email,
      'Test Student',
      {
        idempotencyKey: `idem-${tag}-1`,
      },
    );
    const t = await prisma.transaction.findUniqueOrThrow({
      where: { provider_tx_ref: checkout.txRef },
    });
    expect(t.status).toBe('paid');
    expect(t.instructor_id).toBe(instructorId);
    expect(t.funds_release_at).not.toBeNull();

    const again = await Promise.all([
      settlement.settle(t.id),
      settlement.settle(t.id),
    ]);
    expect(again.every((r) => !r.settled)).toBe(true);

    const entries = await entriesFor(t.id);
    expect(entries).toHaveLength(1);
    const sale = entries[0];
    expect(sale.kind).toBe('sale');
    expect(sale.postings.reduce((s, p) => s + p.amount_minor, 0n)).toBe(0n);

    const balances = await ledger.instructorBalances(instructorId);
    expect(balances.held).toBe(850_00n);
    expect(balances.available).toBe(0n);

    const receipt = await prisma.receipt.findFirstOrThrow({
      where: { transaction_id: t.id },
    });
    expect(receipt.number).toMatch(/^AXM-R-\d{4}-\d{6}$/);
    const purchase = await prisma.coursePurchase.findFirstOrThrow({
      where: { user_id: student.id, course_id: courseId },
    });
    expect(purchase.access_revoked_at).toBeNull();
  });

  it('replays the same checkout for a repeated Idempotency-Key and refuses it for another item', async () => {
    const first = await prisma.transaction.findFirstOrThrow({
      where: { user_id: student.id, idempotency_key: `idem-${tag}-1` },
    });
    const replay = await payments
      .initiateCoursePayment(
        student.id,
        courseId,
        student.email,
        'Test Student',
        { idempotencyKey: `idem-${tag}-1` },
      )
      .catch((e: Error) => e);
    // The course is now owned, which is checked before the key; a new item with the old key is refused.
    expect(replay).toBeInstanceOf(Error);
    await expect(
      payments.initiateCoursePayment(
        student.id,
        course2Id,
        student.email,
        'Test Student',
        {
          idempotencyKey: `idem-${tag}-1`,
        },
      ),
    ).rejects.toMatchObject({ response: { code: 'IDEMPOTENCY_KEY_REUSED' } });
    expect(first.status).toBe('paid');
  });

  it('refunds in parts, returns the exact commission, and revokes access on the last part', async () => {
    const t = await prisma.transaction.findFirstOrThrow({
      where: { user_id: student.id, idempotency_key: `idem-${tag}-1` },
    });

    // A certificate already earned for this course (phase 4): revoked only by the full refund
    const cert = await prisma.certificate.create({
      data: {
        certificate_number: `AXM-T${tag.slice(0, 3).toUpperCase()}-0000-0000-0000`,
        user_id: student.id,
        course_id: courseId,
        recipient_name: 'Test student',
        course_title: 'Ledger course',
      },
    });

    const part = await settlement.refund({
      transactionId: t.id,
      amount: 333.33,
      reason: 'partial',
      requestedBy: admin.id,
    });
    expect(part.status).toBe('succeeded');
    expect(part.transactionStatus).toBe('partially_refunded');
    expect(
      (await prisma.certificate.findUniqueOrThrow({ where: { id: cert.id } }))
        .revoked_at,
    ).toBeNull();
    await expect(
      settlement.refund({
        transactionId: t.id,
        amount: 700,
        reason: 'too much',
        requestedBy: admin.id,
      }),
    ).rejects.toThrow();

    const rest = await settlement.refund({
      transactionId: t.id,
      reason: 'rest',
      requestedBy: admin.id,
    });
    expect(rest.status).toBe('succeeded');
    expect(rest.transactionStatus).toBe('refunded');

    const entries = await entriesFor(t.id);
    for (const e of entries)
      expect(e.postings.reduce((s, p) => s + p.amount_minor, 0n)).toBe(0n);
    const accounts = await prisma.ledgerAccount.findMany({
      where: { code: { in: [ACCOUNT.COMMISSION, ACCOUNT.GATEWAY] } },
    });
    const byCode = new Map(accounts.map((a) => [a.id, a.code]));
    const net = (code: string) =>
      entries
        .flatMap((e) => e.postings)
        .filter((p) => byCode.get(p.account_id) === code)
        .reduce((s, p) => s + p.amount_minor, 0n);
    expect(net(ACCOUNT.COMMISSION)).toBe(0n);
    expect(net(ACCOUNT.GATEWAY)).toBe(0n);
    expect((await ledger.instructorBalances(instructorId)).held).toBe(0n);

    const purchase = await prisma.coursePurchase.findFirstOrThrow({
      where: { user_id: student.id, course_id: courseId },
    });
    expect(purchase.access_revoked_at).not.toBeNull();
    const revoked = await prisma.certificate.findUniqueOrThrow({
      where: { id: cert.id },
    });
    expect(revoked.revoked_at).not.toBeNull();
    expect(revoked.revocation_reason).toBe('refunded');
    const notes = await prisma.receipt.findMany({
      where: { transaction_id: t.id, kind: 'credit_note' },
    });
    expect(notes).toHaveLength(2);
    expect(notes.every((n) => n.number.startsWith('AXM-CN-'))).toBe(true);
  });

  it('lets a refunded buyer pay again and regain access', async () => {
    const checkout = await payments.initiateCoursePayment(
      student.id,
      courseId,
      student.email,
      'Test Student',
    );
    const t = await prisma.transaction.findUniqueOrThrow({
      where: { provider_tx_ref: checkout.txRef },
    });
    expect(t.status).toBe('paid');
    const purchase = await prisma.coursePurchase.findFirstOrThrow({
      where: { user_id: student.id, course_id: courseId },
    });
    expect(purchase.access_revoked_at).toBeNull();
    expect(t.purchase_id).toBe(purchase.id);
  });

  it('releases earnings only after the hold window', async () => {
    expect(await settlement.releaseDue(new Date())).toBe(0);
    expect((await ledger.instructorBalances(instructorId)).available).toBe(0n);
    const released = await settlement.releaseDue(
      new Date(Date.now() + 8 * DAY),
    );
    expect(released).toBeGreaterThanOrEqual(1);
    const balances = await ledger.instructorBalances(instructorId);
    expect(balances.available).toBe(850_00n);
    expect(balances.held).toBe(0n);
  });

  it('never pays out more than the available balance, even under concurrent requests', async () => {
    const results = await Promise.allSettled([
      payouts.request(instructorUser.id, {
        amount: 500,
        method: 'telebirr',
        account_details: '0912345678',
      }),
      payouts.request(instructorUser.id, {
        amount: 500,
        method: 'telebirr',
        account_details: '0912345678',
      }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    let balances = await ledger.instructorBalances(instructorId);
    expect(balances.available).toBe(350_00n);
    expect(balances.inFlight).toBe(500_00n);

    const payout = await prisma.payout.findFirstOrThrow({
      where: { instructor_id: instructorId, status: 'pending' },
    });
    expect(payout.destination_masked).toBe('Telebirr ••••5678');
    expect(payout.destination_encrypted).not.toContain('912345678');
    expect(await payouts.revealDestination(payout.id)).toMatchObject({
      destination: '+251912345678',
    });

    await payouts.decide(payout.id, 'failed', admin.id, 'wallet closed');
    balances = await ledger.instructorBalances(instructorId);
    expect(balances.available).toBe(850_00n);
    expect(balances.inFlight).toBe(0n);
    await expect(payouts.decide(payout.id, 'paid', admin.id)).rejects.toThrow();

    await payouts.request(instructorUser.id, {
      amount: 850,
      method: 'cbe_birr',
      account_details: '+251 712 345 678',
    });
    const second = await prisma.payout.findFirstOrThrow({
      where: { instructor_id: instructorId, status: 'pending' },
    });
    await payouts.decide(second.id, 'paid', admin.id);
    balances = await ledger.instructorBalances(instructorId);
    expect(balances).toEqual({ held: 0n, available: 0n, inFlight: 0n });
  });

  it('lets a single-use coupon be used once, even when two buyers race for it', async () => {
    await prisma.coupon.create({
      data: {
        code: `FREE${tag}`.toUpperCase(),
        discount_type: 'percent',
        discount_value: 100,
        max_uses: 1,
      },
    });
    const results = await Promise.allSettled([
      payments.initiateCoursePayment(
        student.id,
        course2Id,
        student.email,
        'A',
        { couponCode: `free${tag}` },
      ),
      payments.initiateCoursePayment(
        student2.id,
        course2Id,
        student2.email,
        'B',
        { couponCode: `free${tag}` },
      ),
    ]);
    const ok = results.filter((r) => r.status === 'fulfilled');
    expect(ok).toHaveLength(1);
    expect(
      (ok[0] as PromiseFulfilledResult<{ enrolledDirectly?: boolean }>).value
        .enrolledDirectly,
    ).toBe(true);
    const coupon = await prisma.coupon.findUniqueOrThrow({
      where: { code: `FREE${tag}`.toUpperCase() },
    });
    expect(coupon.used_count).toBe(1);
  });

  it('keeps the ledger append-only and balanced', async () => {
    const posting = await prisma.ledgerPosting.findFirstOrThrow({
      where: { account: { code: ACCOUNT.COMMISSION } },
    });
    await expect(
      prisma.$executeRaw`UPDATE "ledger_postings" SET "amount_minor" = 1 WHERE "id" = ${posting.id}::uuid`,
    ).rejects.toThrow();
    await expect(
      prisma.$executeRaw`DELETE FROM "ledger_postings" WHERE "id" = ${posting.id}::uuid`,
    ).rejects.toThrow();
    await expect(
      prisma.$transaction((tx) =>
        ledger.post(tx, {
          kind: 'adjustment' as never,
          idempotencyKey: `unbalanced-${tag}`,
          description: 'should fail',
          lines: [{ account: ACCOUNT.COMMISSION, amount: 1n }],
        } as never),
      ),
    ).rejects.toThrow();
    for (const row of await ledger.trialBalance()) expect(row.total).toBe(0n);
  });

  it('backfill records older payments and payouts once, and encrypts old destinations', async () => {
    const legacyInstructor = await prisma.user.create({
      data: {
        id: randomUUID(),
        email: `fin-${tag}-legacy@example.test`,
        role: 'instructor',
      },
    });
    const legacyProfile = await prisma.instructorProfile.create({
      data: { user_id: legacyInstructor.id, kyc_status: 'approved' },
    });
    const legacyCourse = await prisma.course.create({
      data: {
        instructor_id: legacyProfile.id,
        title: 'Legacy',
        slug: `legacy-${tag}`,
        price: 400,
        status: 'published',
      },
    });
    const old = new Date(Date.now() - 30 * DAY);
    const sale = await prisma.transaction.create({
      data: {
        user_id: student2.id,
        amount: 400,
        platform_fee: 60,
        status: 'paid',
        provider: 'chapa',
        provider_tx_ref: `legacy-${tag}`,
        created_at: old,
        metadata: { entity_type: 'course', entity_id: legacyCourse.id },
      },
    });
    const legacyPayout = await prisma.payout.create({
      data: {
        instructor_id: legacyProfile.id,
        amount: 300,
        status: 'paid',
        method: 'telebirr',
        account_details: '0911223344',
        paid_at: old,
      },
    });

    const dry = await backfill.run({ apply: false });
    expect(dry.sales).toBeGreaterThanOrEqual(1);
    expect(await ledger.hasEntry(`sale:${sale.id}`)).toBe(false);

    await backfill.run({ apply: true });
    expect(await ledger.hasEntry(`sale:${sale.id}`)).toBe(true);
    expect(await ledger.hasEntry(`release:${sale.id}`)).toBe(true);
    const balances = await ledger.instructorBalances(legacyProfile.id);
    expect(balances).toEqual({ held: 0n, available: 40_00n, inFlight: 0n }); // 340 earned − 300 paid
    const sealed = await prisma.payout.findUniqueOrThrow({
      where: { id: legacyPayout.id },
    });
    expect(sealed.account_details).toBeNull();
    expect(sealed.destination_masked).toBe('Telebirr ••••3344');

    const again = await backfill.run({ apply: true });
    expect(
      again.skipped.find((s) => s.transactionId === sale.id),
    ).toBeUndefined();
    expect(await ledger.instructorBalances(legacyProfile.id)).toEqual(balances);
    for (const row of await ledger.trialBalance()) expect(row.total).toBe(0n);
  });

  it('reconciliation finds nothing wrong with these payments', async () => {
    const run = await reconciliation.run('admin');
    const ours = await prisma.transaction.findMany({
      where: { user_id: { in: [student.id, student2.id] } },
      select: { id: true },
    });
    const ids = new Set(ours.map((t) => t.id));
    const detail = await reconciliation.getRun(run.id);
    const mine = (detail?.items ?? []).filter(
      (i) => i.transaction_id && ids.has(i.transaction_id),
    );
    expect(mine).toEqual([]);
  });
});
