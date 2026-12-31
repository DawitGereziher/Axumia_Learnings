import { Module } from '@nestjs/common';
import { CourseAnalyticsController } from './course-analytics.controller';
import { CourseAnalyticsService } from './course-analytics.service';

@Module({
  controllers: [CourseAnalyticsController],
  providers: [CourseAnalyticsService],
})
export class AnalyticsModule {}
