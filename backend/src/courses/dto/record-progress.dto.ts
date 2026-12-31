import {
  IsString,
  IsNumber,
  IsOptional,
  Min,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class RecordProgressDto {
  @ApiProperty({ description: 'Purchase ID for the enrolled course' })
  @IsUUID()
  purchaseId: string;

  @ApiProperty({ description: 'Seconds watched so far', minimum: 0 })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  watchedSeconds: number;

  @ApiPropertyOptional({
    description: 'Total video duration in seconds (client-reported fallback)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  totalSeconds?: number;
}

export class AddQuestionDto {
  @ApiProperty({ maxLength: 200 })
  @IsString()
  @MaxLength(200)
  title: string;

  @ApiProperty({ maxLength: 5000 })
  @IsString()
  @MaxLength(5000)
  details: string;
}

export class AddAnswerDto {
  @ApiProperty({ maxLength: 5000 })
  @IsString()
  @MaxLength(5000)
  answer: string;
}

export class ValidateCouponDto {
  @ApiProperty()
  @IsString()
  @MaxLength(40)
  code: string;

  @ApiPropertyOptional({ description: 'Course to price the coupon against' })
  @IsOptional()
  @IsUUID()
  courseId?: string;
}

export class ToggleCompleteDto {
  @ApiPropertyOptional({ description: 'Optional purchaseId if already known' })
  @IsOptional()
  @IsUUID()
  purchaseId?: string;
}
