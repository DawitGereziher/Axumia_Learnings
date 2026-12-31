import { Module } from '@nestjs/common';
import { LtiModule } from '../lti/lti.module';
import { GamificationModule } from '../gamification/gamification.module';
import { MasteryModule } from '../mastery/mastery.module';
import { XapiService } from './xapi.service';
import { LearningEventsService } from './learning-events.service';
import {
  IntegrationsProcessor,
  IntegrationsScheduler,
} from './integrations.processor';
import { XapiAdminController, XapiController } from './xapi.controller';

/** xAPI records and the worker that sends them and LTI scores out (phase 5). */
@Module({
  imports: [LtiModule, GamificationModule, MasteryModule],
  controllers: [XapiController, XapiAdminController],
  providers: [
    XapiService,
    LearningEventsService,
    IntegrationsProcessor,
    IntegrationsScheduler,
  ],
  exports: [XapiService, LearningEventsService],
})
export class IntegrationsModule {}
