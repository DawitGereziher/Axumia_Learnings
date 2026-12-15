import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Tx } from '../ledger/ledger.service';
import { fromMinor, minorToNumber, percentOf, toMinor } from '../money';

export enum RedemptionStatus {
  RESERVED = 'reserved',
  REDEEMED = 'redeemed',
  RELEASED = 'released',
}

interface CouponRow {
  id: string;
  code: string;
  discount_type: string;
  discount_value: unknown;
  max_uses: number;
  used_count: number;
  expires_at: Date | null;
  is_active: boolean;
  course_id: string | null;
  per_user_limit: number;
}

export interface CouponQuote {
  couponId: string;
  code: string;
  discountType: string;
  discountValue: number;
  listPrice: bigint;
  discount: bigint;
  amount: bigint;
}

/** Discount for a price in minor units; never more than the price, never negative. */
export function couponDiscount(
  type: string,
  value: unknown,
  priceMinor: bigint,
): bigint {
  const raw =
    type === 'fixed'
      ? toMinor(String(value))
      : percentOf(priceMinor, String(value));
  if (raw <= 0n) return 0n;
  return raw > priceMinor ? priceMinor : raw;
}

export function normaliseCouponCode(code: string): string {
  return code.trim().toUpperCase();
}

/**
 * Coupons are reserved when a checkout starts (so the usage limit holds under concurrency),
 * redeemed when the payment settles, and released if the checkout is abandoned or fails.
 */
@Injectable()
export class CouponsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Check a code for a course without reserving it; used by the "apply coupon" button. */
  async quote(
    code: string,
    priceMinor: bigint,
    opts: { userId?: string; courseId?: string } = {},
  ) {
    const coupon = await this.prisma.coupon.findUnique({
      where: { code: normaliseCouponCode(code) },
    });
    this.assertUsable(coupon, opts.courseId);
    if (opts.userId) {
      const used = await this.prisma.couponRedemption.count({
        where: {
          coupon_id: coupon!.id,
          user_id: opts.userId,
          status: {
            in: [RedemptionStatus.RESERVED, RedemptionStatus.REDEEMED],
          },
        },
      });
      if (used >= coupon!.per_user_limit) {
        throw new ForbiddenException('You have already used this coupon');
      }
    }
    return this.toQuote(coupon!, priceMinor);
  }

  /** Public shape of a quote for API responses. */
  describe(quote: CouponQuote) {
    return {
      code: quote.code,
      discount_type: quote.discountType,
      discount_value: quote.discountValue,
      list_price: minorToNumber(quote.listPrice),
      discount: minorToNumber(quote.discount),
      amount: minorToNumber(quote.amount),
      valid: true,
    };
  }

  /**
   * Reserve one use for a pending transaction. The conditional UPDATE takes the coupon row lock,
   * so concurrent checkouts cannot exceed max_uses or the per-user limit.
   */
  async reserve(
    tx: Tx,
    args: {
      code: string;
      userId: string;
      courseId: string;
      priceMinor: bigint;
      transactionId: string;
    },
  ): Promise<CouponQuote> {
    const code = normaliseCouponCode(args.code);
    const updated = await tx.$queryRaw<{ id: string }[]>`
      UPDATE "coupons" SET "used_count" = "used_count" + 1
      WHERE "code" = ${code} AND "is_active" = true AND "used_count" < "max_uses"
        AND ("expires_at" IS NULL OR "expires_at" > now())
        AND ("course_id" IS NULL OR "course_id" = ${args.courseId}::uuid)
      RETURNING "id"`;
    if (updated.length === 0) {
      const coupon = await tx.coupon.findUnique({ where: { code } });
      this.assertUsable(coupon, args.courseId);
      throw new ForbiddenException('Coupon usage limit reached');
    }
    const coupon = await tx.coupon.findUniqueOrThrow({
      where: { id: updated[0].id },
    });
    const used = await tx.couponRedemption.count({
      where: {
        coupon_id: coupon.id,
        user_id: args.userId,
        status: { in: [RedemptionStatus.RESERVED, RedemptionStatus.REDEEMED] },
      },
    });
    if (used >= coupon.per_user_limit) {
      throw new ForbiddenException('You have already used this coupon');
    }
    const quote = this.toQuote(coupon, args.priceMinor);
    await tx.couponRedemption.create({
      data: {
        coupon_id: coupon.id,
        user_id: args.userId,
        transaction_id: args.transactionId,
        discount_amount: fromMinor(quote.discount),
        status: RedemptionStatus.RESERVED,
      },
    });
    return quote;
  }

  async redeem(tx: Tx, transactionId: string): Promise<void> {
    await tx.couponRedemption.updateMany({
      where: {
        transaction_id: transactionId,
        status: RedemptionStatus.RESERVED,
      },
      data: { status: RedemptionStatus.REDEEMED },
    });
  }

  /** Give the use back when a checkout is abandoned or fails. Idempotent. */
  async release(tx: Tx, transactionId: string): Promise<void> {
    const released = await tx.couponRedemption.updateMany({
      where: {
        transaction_id: transactionId,
        status: RedemptionStatus.RESERVED,
      },
      data: { status: RedemptionStatus.RELEASED },
    });
    if (released.count > 0) {
      await tx.$executeRaw`
        UPDATE "coupons" SET "used_count" = GREATEST("used_count" - 1, 0)
        WHERE "id" = (SELECT "coupon_id" FROM "coupon_redemptions" WHERE "transaction_id" = ${transactionId}::uuid)`;
    }
  }

  // ── Admin management ─────────────────────────────────────────────────────────

  async list() {
    return this.prisma.coupon.findMany({
      orderBy: { created_at: 'desc' },
      take: 500,
    });
  }

  async create(dto: {
    code: string;
    discount_type: 'percent' | 'fixed';
    discount_value: number;
    max_uses: number;
    per_user_limit?: number;
    course_id?: string;
    expires_at?: string;
  }) {
    if (dto.discount_type === 'percent' && dto.discount_value > 100) {
      throw new BadRequestException(
        'A percentage discount cannot be more than 100',
      );
    }
    const code = normaliseCouponCode(dto.code);
    const exists = await this.prisma.coupon.findUnique({ where: { code } });
    if (exists)
      throw new BadRequestException('A coupon with this code already exists');
    return this.prisma.coupon.create({
      data: {
        code,
        discount_type: dto.discount_type,
        discount_value: fromMinor(toMinor(dto.discount_value)),
        max_uses: dto.max_uses,
        per_user_limit: dto.per_user_limit ?? 1,
        course_id: dto.course_id ?? null,
        expires_at: dto.expires_at ? new Date(dto.expires_at) : null,
      },
    });
  }

  async setActive(id: string, active: boolean) {
    const coupon = await this.prisma.coupon.findUnique({ where: { id } });
    if (!coupon) throw new NotFoundException('Coupon not found');
    return this.prisma.coupon.update({
      where: { id },
      data: { is_active: active },
    });
  }

  private assertUsable(
    coupon: CouponRow | null,
    courseId?: string,
  ): asserts coupon is CouponRow {
    if (!coupon || !coupon.is_active)
      throw new NotFoundException('Invalid or expired coupon code');
    if (coupon.expires_at && new Date() > coupon.expires_at) {
      throw new ForbiddenException('Coupon code has expired');
    }
    if (coupon.used_count >= coupon.max_uses)
      throw new ForbiddenException('Coupon usage limit reached');
    if (coupon.course_id && courseId && coupon.course_id !== courseId) {
      throw new BadRequestException('This coupon is not valid for this course');
    }
  }

  private toQuote(coupon: CouponRow, priceMinor: bigint): CouponQuote {
    const discount = couponDiscount(
      coupon.discount_type,
      coupon.discount_value,
      priceMinor,
    );
    return {
      couponId: coupon.id,
      code: coupon.code,
      discountType: coupon.discount_type,
      discountValue: Number(String(coupon.discount_value)),
      listPrice: priceMinor,
      discount,
      amount: priceMinor - discount,
    };
  }
}
