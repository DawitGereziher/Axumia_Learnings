import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class OnboardingDto {
  @ApiPropertyOptional({ example: '2004-05-17', description: 'YYYY-MM-DD' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  birth_date?: string;

  @ApiPropertyOptional({
    description: 'Accepts the current terms of service and privacy notice',
  })
  @IsOptional()
  @IsBoolean()
  accept_terms?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  marketing_email?: boolean;
}

export class GuardianRequestDto {
  @ApiProperty({ example: 'parent@example.com' })
  @IsEmail()
  @MaxLength(254)
  guardian_email!: string;
}

export class GuardianDecisionDto {
  @ApiProperty({ enum: ['approve', 'refuse'] })
  @IsIn(['approve', 'refuse'])
  decision!: 'approve' | 'refuse';
}

export class ConsentUpdateDto {
  @ApiProperty()
  @IsBoolean()
  marketing_email!: boolean;
}

export class CodeDto {
  @ApiProperty({ example: '123456' })
  @IsString()
  @Matches(/^\d{6}$/)
  code!: string;
}
