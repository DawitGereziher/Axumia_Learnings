import {
  IsString,
  IsNumber,
  IsInt,
  IsOptional,
  IsArray,
  Min,
  Max,
  MaxLength,
  MinLength,
  IsUUID,
  IsIn,
  ArrayMaxSize,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { COURSE_LANGUAGES, COURSE_LEVELS } from '../course-rules';
import { COURSE_LIMITS, Trim, TrimList } from './course-fields';

export class CreateCourseDto {
  @ApiProperty({ description: 'Course title' })
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(COURSE_LIMITS.titleMax)
  title: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(COURSE_LIMITS.descriptionMax)
  description?: string;

  @ApiPropertyOptional({
    description: 'Price in ETB; 0 is free',
    minimum: 0,
    maximum: COURSE_LIMITS.priceMax,
    default: 0,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(COURSE_LIMITS.priceMax)
  price?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  category_id?: string;

  @ApiPropertyOptional({ enum: COURSE_LEVELS, example: 'beginner' })
  @IsOptional()
  @IsIn(COURSE_LEVELS)
  level?: string;

  @ApiPropertyOptional({ enum: COURSE_LANGUAGES, example: 'am' })
  @IsOptional()
  @IsIn(COURSE_LANGUAGES)
  language?: string;

  @ApiPropertyOptional({ type: [String], maxItems: COURSE_LIMITS.tagsMax })
  @IsOptional()
  @TrimList()
  @IsArray()
  @ArrayMaxSize(COURSE_LIMITS.tagsMax)
  @IsString({ each: true })
  @MaxLength(COURSE_LIMITS.tagMax, { each: true })
  tags?: string[];

  @ApiPropertyOptional({
    description: 'Your uploaded thumbnail key, or an https address',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  thumbnail?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  thumbnail_url?: string;

  @ApiPropertyOptional({ minimum: 0, maximum: 1000, nullable: true })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1000)
  estimated_hours?: number;

  @ApiPropertyOptional({ type: [String], maxItems: COURSE_LIMITS.listMax })
  @IsOptional()
  @TrimList()
  @IsArray()
  @ArrayMaxSize(COURSE_LIMITS.listMax)
  @IsString({ each: true })
  @MaxLength(COURSE_LIMITS.listItemMax, { each: true })
  prerequisites?: string[];

  @ApiPropertyOptional({ type: [String], maxItems: COURSE_LIMITS.listMax })
  @IsOptional()
  @TrimList()
  @IsArray()
  @ArrayMaxSize(COURSE_LIMITS.listMax)
  @IsString({ each: true })
  @MaxLength(COURSE_LIMITS.listItemMax, { each: true })
  learning_objectives?: string[];
}
