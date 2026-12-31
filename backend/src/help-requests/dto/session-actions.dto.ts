import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsNumber,
  Min,
  IsBoolean,
  IsIn,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class SetMeetingLinkDto {
  @ApiProperty({ description: 'Zoom or Google Meet URL' })
  @IsString()
  @IsNotEmpty()
  meetingLink: string;
}

export class UpdateSessionDto {
  @ApiPropertyOptional({ description: 'Meeting link' })
  @IsOptional()
  @IsString()
  meeting_link?: string;

  @ApiPropertyOptional({ description: 'Meeting platform: zoom, google_meet' })
  @IsOptional()
  @IsString()
  platform?: string;

  @ApiPropertyOptional({ description: 'Platform meeting ID' })
  @IsOptional()
  @IsString()
  platform_meeting_id?: string;
}

export class CompleteSessionDto {
  @ApiProperty({
    description: 'Actual hours spent on the help session',
    example: 1.5,
  })
  @Type(() => Number)
  @IsNumber()
  @Min(0.1)
  actualHours: number;
}

export class ConfirmSessionDto {
  @ApiProperty({
    description: 'Whether student confirms completion',
    example: true,
  })
  @Type(() => Boolean)
  @IsBoolean()
  confirmed: boolean;

  /** When disputing: what went wrong, shown to the helper and to support (part 25) */
  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  reason?: string;
}

export class DisputeResponseDto {
  @ApiProperty({ maxLength: 2000 })
  @IsString()
  @MaxLength(2000)
  text!: string;
}

export class DisputeEvidenceDto {
  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ResolveSessionDto {
  @ApiProperty({
    enum: ['release', 'refund'],
    description:
      'release: pay the helper; refund: give the student their money back',
  })
  @IsIn(['release', 'refund'])
  outcome: 'release' | 'refund';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
