import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

export const ADMIN_COURSE_STATUSES = [
  'draft',
  'published',
  'archived',
] as const;

export class UpdateCourseStatusDto {
  @IsIn(ADMIN_COURSE_STATUSES)
  status!: (typeof ADMIN_COURSE_STATUSES)[number];

  /** Told to the instructor when an admin unpublishes or archives the course. */
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export class CreateCategoryDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  /** Lower-case words joined by hyphens; made from the name when left out */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Matches(SLUG, { message: 'slug must be lower-case words joined by hyphens' })
  slug?: string;

  /** An icon name or emoji */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  icon?: string;
}

export class UpdateCategoryDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Matches(SLUG, { message: 'slug must be lower-case words joined by hyphens' })
  slug?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  icon?: string;
}

export const KYC_DECISIONS = ['approved', 'rejected'] as const;

export class KycDecisionDto {
  @IsIn(KYC_DECISIONS)
  status!: (typeof KYC_DECISIONS)[number];

  /** Shown to the instructor when the application is rejected */
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}
