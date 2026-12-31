import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { ACCOUNT } from '../finance.constants';
import { minorToNumber } from '../money';
import { toCsv } from '../../common/csv/csv';

/** Months, days and years in the platform's own time zone unless the instructor names one. */
export const DEFAULT_TZ = 'Africa/Addis_Ababa';

export function validTimeZone(tz?: string): string {
  if (!tz) return DEFAULT_TZ;
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return tz;
  } catch {
    throw new BadRequestException('Unknown time zone');
  }
}

type Row = { bucket: string; kind: string; cls: string; total: bigint };

/** Gross, refunds, fees and net from the ledger postings of sale and refund entries. */
export function fold(rows: Row[]) {
  const out = new Map<
    string,
    { gross: bigint; refunded: bigint; fees: bigint; net: bigint }
  >();
  for (const r of rows) {
    const cur = out.get(r.bucket) ?? {
      gross: 0n,
      refunded: 0n,
      fees: 0n,
      net: 0n,
    };
    const v = BigInt(r.total);
    if (r.cls === 'gateway') {
      if (r.kind === 'sale') cur.gross += v;
      else cur.refunded += -v;
    } else if (r.cls === 'commission') {
      cur.fees += -v;
    } else if (r.cls === 'share') {
      cur.net += -v;
    }
    out.set(r.bucket, cur);
  }
  return out;
}

const money = (m: {
  gross: bigint;
  refunded: bigint;
  fees: bigint;
  net: bigint;
}) => ({
  gross: minorToNumber(m.gross),
  refunded: minorToNumber(m.refunded),
  fees: minorToNumber(m.fees),
  net: minorToNumber(m.net),
});

/**
 * Earnings by month and by course, money waiting to be released, and downloadable statements
 * (platform checklist part 28). Everything is read from the double-entry ledger, so the totals
 * match the balances the payout screen uses.
 */
@Injectable()
export class EarningsReportService {
  constructor(private readonly prisma: PrismaService) {}

  private async profileId(userId: string) {
    const p = await this.prisma.instructorProfile.findUnique({
      where: { user_id: userId },
      select: { id: true },
    });
    if (!p) throw new ForbiddenException('Instructor profile not found');
    return p.id;
  }

  private range(from?: string, to?: string) {
    const end = to ? new Date(to) : new Date();
    const start = from
      ? new Date(from)
      : new Date(end.getTime() - 365 * 86_400_000);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) {
      throw new BadRequestException('Give a valid date range');
    }
    if (end.getTime() - start.getTime() > 5 * 366 * 86_400_000) {
      throw new BadRequestException('A report can cover up to five years');
    }
    return { start, end };
  }

  async report(
    userId: string,
    opts: { from?: string; to?: string; tz?: string },
  ) {
    const instructorId = await this.profileId(userId);
    const tz = validTimeZone(opts.tz);
    const { start, end } = this.range(opts.from, opts.to);
    const cls = `CASE WHEN a."code" = '${ACCOUNT.GATEWAY}' THEN 'gateway'
                      WHEN a."code" = '${ACCOUNT.COMMISSION}' THEN 'commission'
                      WHEN a."code" LIKE 'LIABILITY:INSTRUCTOR_%' THEN 'share'
                      ELSE 'other' END`;

    const monthly = await this.prisma.$queryRawUnsafe<Row[]>(
      `SELECT to_char(date_trunc('month', e."occurred_at" AT TIME ZONE $4), 'YYYY-MM') AS bucket,
              e."kind", ${cls} AS cls, COALESCE(SUM(p."amount_minor"), 0)::bigint AS total
         FROM "journal_entries" e
         JOIN "ledger_postings" p ON p."entry_id" = e."id"
         JOIN "ledger_accounts" a ON a."id" = p."account_id"
        WHERE e."instructor_id" = $1::uuid AND e."kind" IN ('sale', 'refund')
          AND e."occurred_at" >= $2 AND e."occurred_at" <= $3
        GROUP BY 1, 2, 3`,
      instructorId,
      start,
      end,
      tz,
    );

    const byItem = await this.prisma.$queryRawUnsafe<Row[]>(
      `SELECT COALESCE('course:' || cp."course_id"::text,
                       CASE WHEN t."booking_id" IS NOT NULL THEN 'bookings'
                            WHEN t."help_session_id" IS NOT NULL THEN 'help'
                            ELSE 'other' END) AS bucket,
              e."kind", ${cls} AS cls, COALESCE(SUM(p."amount_minor"), 0)::bigint AS total
         FROM "journal_entries" e
         JOIN "ledger_postings" p ON p."entry_id" = e."id"
         JOIN "ledger_accounts" a ON a."id" = p."account_id"
         LEFT JOIN "transactions" t ON t."id" = e."transaction_id"
         LEFT JOIN "course_purchases" cp ON cp."id" = t."purchase_id"
        WHERE e."instructor_id" = $1::uuid AND e."kind" IN ('sale', 'refund')
          AND e."occurred_at" >= $2 AND e."occurred_at" <= $3
        GROUP BY 1, 2, 3`,
      instructorId,
      start,
      end,
    );

    // Each month in the range, so a quiet month shows as zero instead of a gap
    const months: string[] = [];
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
    });
    const monthOf = (d: Date) => fmt.format(d).slice(0, 7);
    const last = monthOf(end);
    for (
      let d = new Date(start);
      months.length < 61;
      d = new Date(d.getTime() + 28 * 86_400_000)
    ) {
      const m = monthOf(d);
      if (!months.includes(m)) months.push(m);
      if (m === last) break;
    }
    const m = fold(monthly);
    const items = fold(byItem);
    const courseIds = [...items.keys()]
      .filter((k) => k.startsWith('course:'))
      .map((k) => k.slice(7));
    const courses = await this.prisma.course.findMany({
      where: { id: { in: courseIds } },
      select: { id: true, title: true },
    });
    const titles = new Map(courses.map((c) => [`course:${c.id}`, c.title]));

    const zero = { gross: 0n, refunded: 0n, fees: 0n, net: 0n };
    const total = [...m.values()].reduce(
      (s, v) => ({
        gross: s.gross + v.gross,
        refunded: s.refunded + v.refunded,
        fees: s.fees + v.fees,
        net: s.net + v.net,
      }),
      zero,
    );

    return {
      from: start,
      to: end,
      time_zone: tz,
      totals: money(total),
      months: months.map((month) => ({
        month,
        ...money(m.get(month) ?? zero),
      })),
      items: [...items.entries()]
        .map(([key, v]) => ({
          key,
          kind: key.startsWith('course:') ? 'course' : key,
          course_id: key.startsWith('course:') ? key.slice(7) : null,
          title: titles.get(key) ?? null,
          ...money(v),
        }))
        .sort((a, b) => b.net - a.net),
      upcoming_releases: await this.upcoming(instructorId, tz),
    };
  }

  /** Money from sales that is still held, by the day it becomes available to withdraw. */
  private async upcoming(instructorId: string, tz: string) {
    const rows = await this.prisma.$queryRawUnsafe<
      { day: string; total: bigint }[]
    >(
      `SELECT to_char(t."funds_release_at" AT TIME ZONE $2, 'YYYY-MM-DD') AS day,
              COALESCE(-SUM(p."amount_minor"), 0)::bigint AS total
         FROM "transactions" t
         JOIN "journal_entries" e ON e."transaction_id" = t."id" AND e."kind" IN ('sale', 'refund')
         JOIN "ledger_postings" p ON p."entry_id" = e."id"
         JOIN "ledger_accounts" a ON a."id" = p."account_id"
        WHERE e."instructor_id" = $1::uuid
          AND t."funds_released_at" IS NULL AND t."funds_release_at" IS NOT NULL
          AND a."code" LIKE 'LIABILITY:INSTRUCTOR_HELD:%'
        GROUP BY 1
       HAVING -SUM(p."amount_minor") > 0
        ORDER BY 1
        LIMIT 60`,
      instructorId,
      tz,
    );
    return rows.map((r) => ({
      date: r.day,
      amount: minorToNumber(BigInt(r.total)),
    }));
  }

  /**
   * One year's statement as CSV: every sale and refund with its fee and net, then each payout
   * with any tax withheld, then the totals. For the instructor's own records and their tax
   * adviser; it is not a tax form.
   */
  async statementCsv(userId: string, year: number, tz?: string) {
    const instructorId = await this.profileId(userId);
    const zone = validTimeZone(tz);
    if (
      !Number.isInteger(year) ||
      year < 2020 ||
      year > new Date().getFullYear() + 1
    ) {
      throw new BadRequestException('Choose a year');
    }
    const lines = await this.prisma.$queryRawUnsafe<
      {
        id: string;
        occurred_at: Date;
        kind: string;
        description: string;
        title: string | null;
        gross: bigint;
        fee: bigint;
        net: bigint;
      }[]
    >(
      `SELECT e."id", e."occurred_at", e."kind", e."description",
              t."metadata"->>'item_title' AS title,
              COALESCE(SUM(p."amount_minor") FILTER (WHERE a."code" = $3), 0)::bigint AS gross,
              COALESCE(-SUM(p."amount_minor") FILTER (WHERE a."code" = $4), 0)::bigint AS fee,
              COALESCE(-SUM(p."amount_minor") FILTER (WHERE a."code" LIKE 'LIABILITY:INSTRUCTOR_%'), 0)::bigint AS net
         FROM "journal_entries" e
         JOIN "ledger_postings" p ON p."entry_id" = e."id"
         JOIN "ledger_accounts" a ON a."id" = p."account_id"
         LEFT JOIN "transactions" t ON t."id" = e."transaction_id"
        WHERE e."instructor_id" = $1::uuid AND e."kind" IN ('sale', 'refund')
          AND date_part('year', e."occurred_at" AT TIME ZONE $2) = $5
        GROUP BY e."id", t."metadata"
        ORDER BY e."occurred_at"`,
      instructorId,
      zone,
      ACCOUNT.GATEWAY,
      ACCOUNT.COMMISSION,
      year,
    );
    const payouts = await this.prisma.$queryRawUnsafe<
      {
        id: string;
        paid_at: Date;
        amount: string;
        withholding_amount: string | null;
        net_amount: string | null;
        method: string;
        destination_masked: string | null;
      }[]
    >(
      `SELECT "id", "paid_at", "amount"::text, "withholding_amount"::text, "net_amount"::text, "method", "destination_masked"
         FROM "payouts"
        WHERE "instructor_id" = $1::uuid AND "status" = 'paid' AND "paid_at" IS NOT NULL
          AND date_part('year', "paid_at" AT TIME ZONE $2) = $3
        ORDER BY "paid_at"`,
      instructorId,
      zone,
      year,
    );

    const day = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const sum = (k: 'gross' | 'fee' | 'net', kind?: string) =>
      lines
        .filter((l) => !kind || l.kind === kind)
        .reduce((s, l) => s + BigInt(l[k]), 0n);
    const dec = (v: string | null) => (v === null ? 0 : Number(v));
    const paid = payouts.reduce((s, p) => s + dec(p.amount), 0);
    const withheld = payouts.reduce((s, p) => s + dec(p.withholding_amount), 0);

    const rows: (string | number | null)[][] = [
      ...lines.map((l) => [
        day.format(l.occurred_at),
        l.kind === 'refund' ? 'refund' : 'sale',
        l.title ?? l.description,
        minorToNumber(BigInt(l.gross)),
        minorToNumber(BigInt(l.fee)),
        minorToNumber(BigInt(l.net)),
        '',
        '',
      ]),
      ...payouts.map((p) => [
        day.format(p.paid_at),
        'payout',
        `${p.method}${p.destination_masked ? ` ${p.destination_masked}` : ''}`,
        dec(p.amount),
        '',
        p.net_amount !== null
          ? dec(p.net_amount)
          : dec(p.amount) - dec(p.withholding_amount),
        dec(p.withholding_amount),
        p.id,
      ]),
      [],
      ['Totals', '', '', '', '', '', '', ''],
      [
        '',
        'sales (gross)',
        '',
        minorToNumber(sum('gross', 'sale')),
        '',
        '',
        '',
        '',
      ],
      [
        '',
        'refunds',
        '',
        minorToNumber(sum('gross', 'refund')),
        '',
        '',
        '',
        '',
      ],
      ['', 'platform fees', '', '', minorToNumber(sum('fee')), '', '', ''],
      ['', 'net earnings', '', '', '', minorToNumber(sum('net')), '', ''],
      ['', 'paid out', '', paid, '', paid - withheld, withheld, ''],
    ];
    return toCsv(
      [
        'date',
        'type',
        'item',
        'gross_etb',
        'platform_fee_etb',
        'net_etb',
        'tax_withheld_etb',
        'reference',
      ],
      rows,
    );
  }
}
