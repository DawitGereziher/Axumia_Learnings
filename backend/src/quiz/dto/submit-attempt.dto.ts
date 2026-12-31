import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsNumber,
  IsArray,
  IsUUID,
  ValidateNested,
  ArrayMaxSize,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class SubmittedAnswerDto {
  @ApiProperty({ description: 'ID of the question being answered' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  question_id: string;

  @ApiProperty({
    description:
      'For choice questions, the index of the option as shown in this attempt (for multiple_select, every picked index joined by commas, e.g. "0,2"); for text, the answer',
  })
  @IsString()
  @MaxLength(2000)
  answer: string;
}

export class SubmitAttemptDto {
  @ApiPropertyOptional({
    description:
      'The attempt returned by POST /quizzes/:id/attempts. Required for timed, drawn or shuffled quizzes.',
  })
  @IsOptional()
  @IsUUID()
  attempt_id?: string;

  @ApiProperty({
    type: [SubmittedAnswerDto],
    description: 'List of answers submitted for the quiz',
  })
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => SubmittedAnswerDto)
  answers: SubmittedAnswerDto[];

  @ApiPropertyOptional({
    description:
      'Ignored: the server measures time from the attempt start. Kept so older apps can still send it.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  time_taken?: number;
}

/** The answers given so far on an open attempt (part 19). */
export class SaveAnswersDto {
  @ApiProperty({ type: [SubmittedAnswerDto] })
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => SubmittedAnswerDto)
  answers: SubmittedAnswerDto[];
}
