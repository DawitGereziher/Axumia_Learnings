import { IsBoolean, IsIn, IsOptional } from 'class-validator';
import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { CourseStatus } from '../../common/enums';
import { CreateCourseDto } from './create-course.dto';

/**
 * Every course field is optional here. A title that is sent can't be empty, and
 * `category_id: null` takes the course out of its category.
 */
export class UpdateCourseDto extends PartialType(CreateCourseDto) {
  @ApiPropertyOptional({
    enum: CourseStatus,
    description:
      'Older apps only; use the publish, unpublish, archive and restore routes',
  })
  @IsOptional()
  @IsIn(Object.values(CourseStatus))
  status?: CourseStatus;

  @ApiPropertyOptional({ description: 'Older apps only; use publish' })
  @IsOptional()
  @IsBoolean()
  is_published?: boolean;
}
