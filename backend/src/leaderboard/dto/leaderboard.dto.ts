import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PERIODS, type Period } from '../periods';
import { LEARNER_VISIBILITIES, type LearnerVisibility } from '../scoring';

export class LearnerBoardQueryDto {
  @ApiPropertyOptional({ enum: PERIODS, default: 'week' })
  @IsOptional()
  @IsIn(PERIODS)
  period?: Period;

  @ApiPropertyOptional({
    description:
      'Rank only within this course (learners of the course, its instructor and admins)',
  })
  @IsOptional()
  @IsUUID()
  course_id?: string;
}

export class InstructorBoardQueryDto {
  @ApiPropertyOptional({ enum: PERIODS, default: 'month' })
  @IsOptional()
  @IsIn(PERIODS)
  period?: Period;
}

export class StandingQueryDto {
  @ApiPropertyOptional({ description: 'My standing within this course' })
  @IsOptional()
  @IsUUID()
  course_id?: string;
}

export class UpdateLeaderboardPreferencesDto {
  @ApiPropertyOptional({
    enum: LEARNER_VISIBILITIES,
    description:
      'public: name and photo; anonymous: ranked as "Anonymous learner"; hidden: not on public boards',
  })
  @IsOptional()
  @IsIn(LEARNER_VISIBILITIES)
  learner_visibility?: LearnerVisibility;

  @ApiPropertyOptional({ description: 'Show me on the instructor board' })
  @IsOptional()
  @IsBoolean()
  instructor_visible?: boolean;
}

export class LeaderboardExclusionDto {
  @ApiProperty({ description: 'Why this person is taken off the boards' })
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason!: string;
}
