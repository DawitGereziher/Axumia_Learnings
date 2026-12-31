import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

/** Why someone reports a review (platform checklist part 22). */
export const REPORT_REASONS = [
  'spam',
  'offensive',
  'fake',
  'off_topic',
  'personal_info',
  'other',
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

/** Distinct open reports that flag a review for moderators; it stays visible until they decide. */
export const REPORTS_TO_FLAG = 3;

export class ReportReviewDto {
  @ApiProperty({ enum: REPORT_REASONS })
  @IsIn(REPORT_REASONS)
  reason!: ReportReason;

  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;
}

export class ModerateReviewDto {
  @ApiProperty({ enum: ['hide', 'show', 'feature', 'unfeature'] })
  @IsIn(['hide', 'show', 'feature', 'unfeature'])
  action!: 'hide' | 'show' | 'feature' | 'unfeature';

  /** Shown to the reviewer when their review is hidden. */
  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class ReviewReportDecisionDto {
  @ApiProperty({ enum: ['approved', 'rejected', 'resolved', 'dismissed'] })
  @IsIn(['approved', 'rejected', 'resolved', 'dismissed'])
  status!: 'approved' | 'rejected' | 'resolved' | 'dismissed';

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  resolution?: string;
}
