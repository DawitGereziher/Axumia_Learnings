import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

export const CLIENT_PLATFORMS = ['web', 'android', 'ios'] as const;
export type ClientPlatform = (typeof CLIENT_PLATFORMS)[number];

/** One error that a browser or the phone app caught and could not recover from. */
export class ClientErrorDto {
  @ApiProperty({ enum: CLIENT_PLATFORMS })
  @IsIn(CLIENT_PLATFORMS)
  platform!: ClientPlatform;

  @ApiProperty({ description: 'Error type, e.g. TypeError or FlutterError' })
  @IsString()
  @Matches(/^[A-Za-z0-9_.$<>-]{1,80}$/)
  kind!: string;

  @ApiProperty({ maxLength: 1000 })
  @IsString()
  @MaxLength(1000)
  message!: string;

  @ApiPropertyOptional({ maxLength: 8000 })
  @IsOptional()
  @IsString()
  @MaxLength(8000)
  stack?: string;

  @ApiPropertyOptional({
    description:
      'Route pattern or screen name, never a full address: /courses/[slug], CourseDetailScreen',
  })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_/[\]().:-]{1,120}$/)
  where?: string;

  @ApiPropertyOptional({ description: 'App version or web build id' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_.+-]{1,40}$/)
  release?: string;

  @ApiPropertyOptional({ description: 'dev, staging or production' })
  @IsOptional()
  @IsIn(['dev', 'staging', 'production'])
  environment?: string;
}
