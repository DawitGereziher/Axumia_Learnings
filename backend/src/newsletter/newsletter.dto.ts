import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

export class SubscribeNewsletterDto {
  @ApiProperty({ example: 'learner@example.com' })
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @ApiPropertyOptional({
    description: 'Where the form was, e.g. web_footer or mobile_settings',
  })
  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9_]{1,50}$/)
  source?: string;
}
