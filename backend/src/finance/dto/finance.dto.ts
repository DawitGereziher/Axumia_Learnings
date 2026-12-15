import { Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PayoutMethod } from '../../common/enums';

export class PayoutRequestDto {
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(10_000_000)
  amount!: number;

  @IsIn(Object.values(PayoutMethod))
  method!: string;

  /** Mobile number for Telebirr / CBE Birr; bank name and account number for a bank transfer */
  @IsString()
  @MinLength(5)
  @MaxLength(200)
  account_details!: string;

  /** The 6-digit code emailed when this destination has not been paid to before */
  @IsOptional()
  @IsString()
  @Matches(/^\d{6}$/)
  confirmation_code?: string;
}

export const PAYOUT_DECISIONS = [
  'processing',
  'paid',
  'failed',
  'rejected',
] as const;

export class PayoutDecisionDto {
  @IsIn(PAYOUT_DECISIONS)
  decision!: (typeof PAYOUT_DECISIONS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

/** Older admin screen: PATCH /admin/payouts/:id { status, notes } */
export class LegacyPayoutStatusDto {
  @IsIn(PAYOUT_DECISIONS)
  status!: (typeof PAYOUT_DECISIONS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class RefundRequestDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class CouponQuoteDto {
  @IsString()
  @MinLength(2)
  @MaxLength(40)
  code!: string;

  /** When given, the response includes the discounted price for this course */
  @IsOptional()
  @IsUUID()
  courseId?: string;
}

export class CreateCouponDto {
  @Matches(/^[A-Za-z0-9_-]{3,40}$/, {
    message: 'code: 3–40 letters, digits, _ or -',
  })
  code!: string;

  @IsIn(['percent', 'fixed'])
  discount_type!: 'percent' | 'fixed';

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  discount_value!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  max_uses!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  per_user_limit?: number;

  @IsOptional()
  @IsUUID()
  course_id?: string;

  @IsOptional()
  @IsDateString()
  expires_at?: string;
}

export class CheckoutDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(40)
  couponCode?: string;
}
