import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class RevokeCertificateDto {
  @ApiProperty({ example: 'Completed with another learner’s account' })
  @IsString()
  @MinLength(3)
  @MaxLength(480)
  reason!: string;
}
