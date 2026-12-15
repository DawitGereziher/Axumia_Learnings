import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ACCOUNT,
  AccountType,
  DEFAULT_CURRENCY,
  EntryKind,
} from '../finance.constants';

export type Tx = Prisma.TransactionClient;

export interface PostingLine {
  account: string;
  /** Debit positive, credit negative, in minor units. Zero lines are dropped. */
  amount: bigint;
}

export interface EntryInput {
  kind: EntryKind;
  idempotencyKey: string;
  description: string;
  lines: PostingLine[];
  currency?: string;
  transactionId?: string | null;
  refundId?: string | null;
  payoutId?: string | null;
  instructorId?: string | null;
  createdBy?: string | null;
  occurredAt?: Date;
}

export interface PostedEntry {
  id: string;
  created: boolean;
}

export interface InstructorBalances {
  held: bigint;
  available: bigint;
  inFlight: bigint;
}

const TYPE_BY_PREFIX: Record<string, AccountType> = {
  ASSET: 'asset',
  LIABILITY: 'liability',
  REVENUE: 'revenue',
  EXPENSE: 'expense',
};

/** Instructor profile id carried at the end of an instructor account code, if any. */
function instructorOf(code: string): string | null {
  const match =
    /^LIABILITY:(?:INSTRUCTOR_HELD|INSTRUCTOR_AVAILABLE|PAYOUT_IN_FLIGHT):(.+)$/.exec(
      code,
    );
  return match ? match[1] : null;
}

/**
 * The only writer of the double-entry ledger. Entries are posted inside the caller's database
 * transaction so that a business change (a payment settled, a payout requested) and its money
 * movement commit or roll back together. The database rejects unbalanced entries and any
 * UPDATE or DELETE of ledger rows; balances are always sums of postings.
 */
@Injectable()
export class LedgerService {
  private readonly logger = new Logger(LedgerService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Post a balanced entry once per idempotency key. Must run inside `prisma.$transaction`. */
  async post(tx: Tx, input: EntryInput): Promise<PostedEntry> {
    const currency = input.currency ?? DEFAULT_CURRENCY;
    const lines = input.lines.filter((line) => line.amount !== 0n);
    if (lines.length < 2) {
      throw new Error(
        `Journal entry ${input.idempotencyKey} needs at least two non-zero lines`,
      );
    }
    const total = lines.reduce((sum, line) => sum + line.amount, 0n);
    if (total !== 0n) {
      throw new Error(
        `Journal entry ${input.idempotencyKey} does not balance (off by ${total})`,
      );
    }

    // Serialise concurrent posts of the same business event, then make the second one a no-op.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'ledger:' + input.idempotencyKey}, 0))`;
    const existing = await tx.journalEntry.findUnique({
      where: { idempotency_key: input.idempotencyKey },
      select: { id: true },
    });
    if (existing) return { id: existing.id, created: false };

    const accountIds = new Map<string, string>();
    for (const line of lines) {
      if (!accountIds.has(line.account)) {
        accountIds.set(
          line.account,
          await this.ensureAccount(tx, line.account, currency),
        );
      }
    }

    const entry = await tx.journalEntry.create({
      data: {
        kind: input.kind,
        idempotency_key: input.idempotencyKey,
        description: input.description.slice(0, 500),
        transaction_id: input.transactionId ?? null,
        refund_id: input.refundId ?? null,
        payout_id: input.payoutId ?? null,
        instructor_id: input.instructorId ?? null,
        created_by: input.createdBy ?? null,
        occurred_at: input.occurredAt ?? new Date(),
      },
      select: { id: true },
    });
    await tx.ledgerPosting.createMany({
      data: lines.map((line) => ({
        entry_id: entry.id,
        account_id: accountIds.get(line.account)!,
        amount_minor: line.amount,
        currency,
      })),
    });
    return { id: entry.id, created: true };
  }

  /** Whether an entry with this idempotency key exists (e.g. "sale:<transaction id>"). */
  async hasEntry(key: string, tx: Tx = this.prisma): Promise<boolean> {
    const found = await tx.journalEntry.findUnique({
      where: { idempotency_key: key },
      select: { id: true },
    });
    return !!found;
  }

  /** Signed balance of one account (debit positive). Missing account → 0. */
  async accountBalance(code: string, tx: Tx = this.prisma): Promise<bigint> {
    const rows = await tx.$queryRaw<{ total: bigint | null }[]>`
      SELECT COALESCE(SUM(p."amount_minor"), 0)::bigint AS total
      FROM "ledger_postings" p JOIN "ledger_accounts" a ON a."id" = p."account_id"
      WHERE a."code" = ${code}`;
    return rows[0]?.total ?? 0n;
  }

  /**
   * What the platform owes an instructor, by bucket, as positive numbers.
   * Liabilities carry credit (negative) balances, so each is negated.
   */
  async instructorBalances(
    instructorId: string,
    tx: Tx = this.prisma,
  ): Promise<InstructorBalances> {
    const rows = await tx.$queryRaw<{ code: string; total: bigint }[]>`
      SELECT a."code", COALESCE(SUM(p."amount_minor"), 0)::bigint AS total
      FROM "ledger_accounts" a LEFT JOIN "ledger_postings" p ON p."account_id" = a."id"
      WHERE a."instructor_id" = ${instructorId}::uuid
      GROUP BY a."code"`;
    const of = (code: string) =>
      -(rows.find((row) => row.code === code)?.total ?? 0n);
    return {
      held: of(ACCOUNT.instructorHeld(instructorId)),
      available: of(ACCOUNT.instructorAvailable(instructorId)),
      inFlight: of(ACCOUNT.payoutInFlight(instructorId)),
    };
  }

  /** Sum of all postings per currency; must always be zero. */
  async trialBalance(
    tx: Tx = this.prisma,
  ): Promise<{ currency: string; total: bigint }[]> {
    return tx.$queryRaw<{ currency: string; total: bigint }[]>`
      SELECT "currency", COALESCE(SUM("amount_minor"), 0)::bigint AS total
      FROM "ledger_postings" GROUP BY "currency"`;
  }

  /** Balances of every account, for the admin finance view. */
  async accountBalances(tx: Tx = this.prisma) {
    return tx.$queryRaw<
      {
        code: string;
        type: string;
        instructor_id: string | null;
        currency: string;
        total: bigint;
      }[]
    >`
      SELECT a."code", a."type", a."instructor_id", a."currency",
             COALESCE(SUM(p."amount_minor"), 0)::bigint AS total
      FROM "ledger_accounts" a LEFT JOIN "ledger_postings" p ON p."account_id" = a."id"
      GROUP BY a."id" ORDER BY a."code"`;
  }

  private async ensureAccount(
    tx: Tx,
    code: string,
    currency: string,
  ): Promise<string> {
    const type = TYPE_BY_PREFIX[code.split(':')[0]];
    if (!type) throw new Error(`Unknown ledger account type for ${code}`);
    const instructorId = instructorOf(code);
    // ON CONFLICT DO NOTHING: accounts are append-only, so an upsert's UPDATE would be refused.
    await tx.$executeRaw`
      INSERT INTO "ledger_accounts" ("id", "code", "type", "instructor_id", "currency")
      VALUES (gen_random_uuid(), ${code}, ${type}, ${instructorId}::uuid, ${currency})
      ON CONFLICT ("code") DO NOTHING`;
    const account = await tx.ledgerAccount.findUniqueOrThrow({
      where: { code },
      select: { id: true },
    });
    return account.id;
  }
}
