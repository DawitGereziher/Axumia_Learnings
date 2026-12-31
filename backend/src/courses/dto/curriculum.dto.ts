import {
  IsArray,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateNested,
  ArrayMaxSize,
  ValidateIf,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { COURSE_LIMITS, Trim } from './course-fields';

export class UpdateSectionDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(COURSE_LIMITS.sectionTitleMax)
  title?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(2000)
  description?: string;
}

export class LessonPlacementDto {
  @ApiProperty()
  @IsUUID()
  id: string;

  @ApiProperty({ nullable: true, description: 'Null: not in a section' })
  @ValidateIf((o: LessonPlacementDto) => o.section_id !== null)
  @IsUUID()
  section_id: string | null;
}

export class CurriculumOrderDto {
  @ApiProperty({ type: [String], description: 'Every section id, in order' })
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  sections: string[];

  @ApiProperty({
    type: [LessonPlacementDto],
    description: 'Every lesson, in order, with its section',
  })
  @IsArray()
  @ArrayMaxSize(2000)
  @ValidateNested({ each: true })
  @Type(() => LessonPlacementDto)
  lessons: LessonPlacementDto[];
}
