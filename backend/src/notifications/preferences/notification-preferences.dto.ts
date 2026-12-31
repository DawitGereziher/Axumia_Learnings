import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { NOTIFICATION_CATEGORIES } from '../catalog';

export const DIGEST_FREQUENCIES = ['off', 'daily', 'weekly'] as const;
export type DigestFrequency = (typeof DIGEST_FREQUENCIES)[number];

export class UpdateNotificationSettingsDto {
  @ApiPropertyOptional({
    enum: NOTIFICATION_CATEGORIES,
    isArray: true,
    description: 'Categories with email turned off',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(NOTIFICATION_CATEGORIES.length)
  @IsIn(NOTIFICATION_CATEGORIES, { each: true })
  email_off?: string[];

  @ApiPropertyOptional({
    enum: NOTIFICATION_CATEGORIES,
    isArray: true,
    description: 'Categories with push notifications turned off',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(NOTIFICATION_CATEGORIES.length)
  @IsIn(NOTIFICATION_CATEGORIES, { each: true })
  push_off?: string[];

  @ApiPropertyOptional({ enum: DIGEST_FREQUENCIES })
  @IsOptional()
  @IsIn(DIGEST_FREQUENCIES)
  digest?: DigestFrequency;
}

export class UnregisterPushDeviceDto {
  @ApiProperty({
    description: 'The registration token given when the device was added',
  })
  @IsString()
  @MaxLength(512)
  token!: string;
}

export class RegisterPushDeviceDto {
  @ApiProperty({ description: 'Firebase Cloud Messaging registration token' })
  @IsString()
  @MaxLength(512)
  @Matches(/^[A-Za-z0-9_:.-]{20,512}$/)
  token!: string;

  @ApiProperty({ enum: ['android', 'ios', 'web'] })
  @IsIn(['android', 'ios', 'web'])
  platform!: 'android' | 'ios' | 'web';
}
