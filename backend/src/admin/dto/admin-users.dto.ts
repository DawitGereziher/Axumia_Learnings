import { Type } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import { ADMIN_AREAS } from '../admin-areas';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDate,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const USER_ROLES = ['student', 'instructor', 'admin'] as const;
export const SETTABLE_USER_STATUSES = ['active', 'suspended'] as const;

export class UpdateUserRoleDto {
  @IsIn(USER_ROLES)
  role!: (typeof USER_ROLES)[number];
}

export class UpdateUserStatusDto {
  @IsIn(SETTABLE_USER_STATUSES)
  status!: (typeof SETTABLE_USER_STATUSES)[number];

  /** Why; kept in the audit log */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class VerifyUserEmailDto {
  @IsOptional()
  @IsBoolean()
  is_email_verified?: boolean;
}

export class AuditLogQueryDto {
  @IsOptional()
  @IsUUID()
  actorId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  action?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  targetType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  targetId?: string;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  from?: Date;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  to?: Date;

  @IsOptional()
  @IsUUID()
  cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

export class UpdateAdminAreasDto {
  @ApiProperty({
    enum: ADMIN_AREAS,
    isArray: true,
    description: 'Areas this admin may use; an empty list gives every area',
  })
  @IsArray()
  @ArrayMaxSize(ADMIN_AREAS.length)
  @IsIn(ADMIN_AREAS, { each: true })
  areas!: string[];
}
