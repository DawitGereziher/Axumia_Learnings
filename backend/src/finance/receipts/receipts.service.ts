import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { FinanceSettings } from '../finance.settings';
import { Tx } from '../ledger/ledger.service';
import { fromMinor, MoneyInput, mulDivRound, toMinor } from '../money';

export type DocumentSeries = 'R' | 'CN';

interface Buyer {
  name: string;
  email: string;
}

/** Tax part of a VAT-inclusive amount: total × rate / (100 + rate), rounded half up. */
export function inclusiveTax(totalMinor: bigint, ratePercent: number): bigint {
  if (!ratePercent) return 0n;
  const rateBp = toMinor(ratePercent); // 15 % → 1500
  return mulDivRound(totalMinor, rateBp, 10_000n + rateBp);
}

/** Year in the business time zone (Addis Ababa), so numbering restarts at local midnight on 1 January. */
export function businessYear(
  at: Date,
  timeZone = 'Africa/Addis_Ababa',
): number {
  return Number(
    new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric' }).format(at),
  );
}

export function formatDocumentNumber(
  series: DocumentSeries,
  year: number,
  value: number,
): string {
  return `AXM-${series}-${year}-${String(value).padStart(6, '0')}`;
}

/**
 * Receipts and credit notes with gapless numbers per series and year. The number is taken
 * inside the same database transaction as the payment or refund, holding the sequence row
 * lock until commit, so a rolled-back payment never burns a number.
 */
@Injectable()
export class ReceiptsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: FinanceSettings,
  ) {}

  async nextNumber(
    tx: Tx,
    series: DocumentSeries,
    at: Date = new Date(),
  ): Promise<string> {
    const year = businessYear(at);
    const rows = await tx.$queryRaw<{ value: number }[]>`
      INSERT INTO "document_sequences" ("series", "year", "next_value") VALUES (${series}, ${year}, 2)
      ON CONFLICT ("series", "year")
      DO UPDATE SET "next_value" = "document_sequences"."next_value" + 1
      RETURNING "next_value" - 1 AS value`;
    return formatDocumentNumber(series, year, Number(rows[0].value));
  }

  /** Issue the receipt for a settled payment (once per transaction). */
  async issueReceipt(
    tx: Tx,
    transaction: {
      id: string;
      user_id: string;
      amount: unknown;
      list_price: unknown;
      discount_amount: unknown;
      currency: string;
      metadata: unknown;
    },
    buyer: Buyer,
  ) {
    const existing = await tx.receipt.findFirst({
      where: { transaction_id: transaction.id, kind: 'receipt' },
    });
    if (existing) return existing;

    const total = toMinor(transaction.amount as MoneyInput);
    const discount = toMinor((transaction.discount_amount ?? 0) as MoneyInput);
    const listPrice =
      transaction.list_price != null
        ? toMinor(transaction.list_price as MoneyInput)
        : total + discount;
    const seller = this.settings.seller;
    const meta = (transaction.metadata ?? {}) as Record<string, unknown>;
    const description =
      typeof meta.item_title === 'string' ? meta.item_title : 'Axumia purchase';

    return tx.receipt.create({
      data: {
        number: await this.nextNumber(tx, 'R'),
        kind: 'receipt',
        transaction_id: transaction.id,
        user_id: transaction.user_id,
        currency: transaction.currency,
        total: fromMinor(total),
        tax_total: fromMinor(inclusiveTax(total, seller.vat_rate_percent)),
        lines: [
          {
            description,
            quantity: 1,
            unit_price: fromMinor(listPrice),
            discount: fromMinor(discount),
            amount: fromMinor(total),
          },
        ],
        seller: { ...seller },
        buyer: { ...buyer },
      },
    });
  }

  /** Issue a credit note for a succeeded refund (once per refund). */
  async issueCreditNote(
    tx: Tx,
    refund: { id: string; amount: unknown; currency: string; reason: string },
    transaction: { id: string; user_id: string; metadata: unknown },
    buyer: Buyer,
  ) {
    const existing = await tx.receipt.findUnique({
      where: { refund_id: refund.id },
    });
    if (existing) return existing;
    const original = await tx.receipt.findFirst({
      where: { transaction_id: transaction.id, kind: 'receipt' },
      select: { number: true },
    });
    const total = toMinor(String(refund.amount));
    const seller = this.settings.seller;
    const meta = (transaction.metadata ?? {}) as Record<string, unknown>;
    const item =
      typeof meta.item_title === 'string' ? meta.item_title : 'Axumia purchase';

    return tx.receipt.create({
      data: {
        number: await this.nextNumber(tx, 'CN'),
        kind: 'credit_note',
        transaction_id: transaction.id,
        refund_id: refund.id,
        user_id: transaction.user_id,
        currency: refund.currency,
        total: fromMinor(-total),
        tax_total: fromMinor(-inclusiveTax(total, seller.vat_rate_percent)),
        lines: [
          {
            description: `Refund: ${item}${original ? ` (receipt ${original.number})` : ''}`,
            reason: refund.reason,
            quantity: 1,
            unit_price: fromMinor(-total),
            discount: '0.00',
            amount: fromMinor(-total),
          },
        ],
        seller: { ...seller },
        buyer: { ...buyer },
      },
    });
  }

  async listForUser(userId: string) {
    return this.prisma.receipt.findMany({
      where: { user_id: userId },
      orderBy: { issued_at: 'desc' },
      take: 200,
    });
  }

  /** A receipt is readable by its buyer only (admins read through the finance endpoints). */
  async getForUser(userId: string, id: string) {
    const receipt = await this.prisma.receipt.findUnique({ where: { id } });
    if (!receipt || receipt.user_id !== userId)
      throw new NotFoundException('Receipt not found');
    return receipt;
  }
}
