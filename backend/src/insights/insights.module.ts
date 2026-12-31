import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { InsightsController } from './insights.controller';
import { FlagsService } from './flags.service';
import { MetricsService } from './metrics.service';
import { NudgesService } from './nudges.service';
import { RecommendationsService } from './recommendations.service';
import { InsightsProcessor, InsightsScheduler } from './insights.processor';

// Phase H: feature flags and experiments, daily totals, recommendations, reminders (docs/INSIGHTS.md).
@Module({
  imports: [NotificationsModule],
  controllers: [InsightsController],
  providers: [
    FlagsService,
    MetricsService,
    NudgesService,
    RecommendationsService,
    InsightsProcessor,
    InsightsScheduler,
  ],
})
export class InsightsModule {}
