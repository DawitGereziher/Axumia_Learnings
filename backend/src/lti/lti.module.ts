import { Module } from '@nestjs/common';
import { LtiKeysService } from './lti-keys.service';
import { PlatformKeysService } from './platform-keys.service';
import { LtiLaunchService } from './lti-launch.service';
import { LtiLicenceService } from './lti-licence.service';
import { LtiServicesClient } from './lti-services.service';
import { LtiScoresService } from './lti-scores.service';
import { LtiAdminService } from './lti-admin.service';
import {
  LtiAdminController,
  LtiController,
  LtiDeepLinkingController,
} from './lti.controller';

/** Axumia as an LTI 1.3 / LTI Advantage tool (phase 5, I-01). */
@Module({
  controllers: [LtiController, LtiDeepLinkingController, LtiAdminController],
  providers: [
    LtiKeysService,
    PlatformKeysService,
    LtiLaunchService,
    LtiLicenceService,
    LtiServicesClient,
    LtiScoresService,
    LtiAdminService,
  ],
  exports: [LtiScoresService, LtiLaunchService, LtiKeysService],
})
export class LtiModule {}
