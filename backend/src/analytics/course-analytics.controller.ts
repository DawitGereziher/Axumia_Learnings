import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { DAuthGuard } from '../common/guards/d-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import {
  AuthUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { CourseAnalyticsService } from './course-analytics.service';

@ApiTags('Instructor analytics')
@ApiBearerAuth()
@UseGuards(DAuthGuard, RolesGuard)
@Roles('instructor', 'admin')
@Controller('instructor/courses')
export class CourseAnalyticsController {
  constructor(private readonly analytics: CourseAnalyticsService) {}

  @Get(':courseId/analytics')
  @ApiOperation({
    summary:
      '[Instructor] One course: enrolments by month, completion, progress lesson by lesson, quiz results and ratings',
  })
  @ApiQuery({ name: 'tz', required: false })
  forCourse(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @CurrentUser() user: AuthUser,
    @Query('tz') tz?: string,
  ) {
    return this.analytics.forCourse(user, courseId, tz);
  }
}
