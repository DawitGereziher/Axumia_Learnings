import {
  IsUUID,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SESSION_TYPE_NAMES, type SessionType } from '../session-pricing';

export class CreateSlotDto {
  @ApiProperty({ example: '2027-01-10T09:00:00.000Z' })
  @IsDateString()
  starts_at: string;

  @ApiProperty({ example: '2027-01-10T10:00:00.000Z' })
  @IsDateString()
  ends_at: string;

  @ApiPropertyOptional({ enum: SESSION_TYPE_NAMES, default: '1-on-1' })
  @IsOptional()
  @IsIn(SESSION_TYPE_NAMES)
  session_type?: SessionType;

  @ApiPropertyOptional({
    description: 'Seats; at most what the session type allows',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  max_participants?: number;
}

export class RequestBookingDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @ApiPropertyOptional({
    deprecated: true,
    description: 'Ignored: the slot sets the session type',
  })
  @IsOptional()
  @IsString()
  session_type?: string;
}

export class ConfirmBookingDto {
  @ApiProperty()
  @IsString()
  @MaxLength(500)
  meetingLink: string;
}

export class RejectBookingDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class NoShowDto {
  @ApiPropertyOptional({
    enum: ['instructor', 'student'],
    default: 'instructor',
    description:
      'Who missed the session: the instructor (student is refunded) or the student (instructor is paid)',
  })
  @IsOptional()
  @IsIn(['instructor', 'student'])
  who?: 'instructor' | 'student';
}

export class AdminBookingsQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(30)
  status?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;
}

/** Another free time of the same instructor (platform checklist part 24). */
export class RescheduleBookingDto {
  @ApiProperty({ description: 'The new slot' })
  @IsUUID()
  slot_id!: string;
}
