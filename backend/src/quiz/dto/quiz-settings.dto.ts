import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { REVIEW_MODES } from '../grading';

/** Question pool and review settings shared by create and update (phase 4). */
export class QuizPoolSettingsDto {
  @ApiPropertyOptional({
    description:
      'Draw this many questions at random for each attempt (null for all questions)',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  questions_per_attempt?: number | null;

  @ApiPropertyOptional({ description: 'Show questions in a random order' })
  @IsOptional()
  @IsBoolean()
  shuffle_questions?: boolean;

  @ApiPropertyOptional({
    description: 'Show multiple-choice options in a random order',
  })
  @IsOptional()
  @IsBoolean()
  shuffle_options?: boolean;

  @ApiPropertyOptional({
    enum: REVIEW_MODES,
    description: 'When learners may see correct answers and explanations',
  })
  @IsOptional()
  @IsIn(REVIEW_MODES as unknown as string[])
  review_mode?: (typeof REVIEW_MODES)[number];
}
