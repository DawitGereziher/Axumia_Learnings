import { ConfigService } from '@nestjs/config';
import type { Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { LtiKeysService } from '../lti/lti-keys.service';
import { LtiServicesClient } from '../lti/lti-services.service';
import { LtiScoresService } from '../lti/lti-scores.service';
import { LearningEventsService } from './learning-events.service';
import { XapiService } from './xapi.service';
import { GamificationService } from '../gamification/gamification.service';

/** Learning events wired to a real database and a queue that does nothing (for database tests). */
export function learningEventsForTests(
  prisma: PrismaService,
  config: ConfigService,
) {
  const xapi = new XapiService(prisma, config);
  const scores = new LtiScoresService(
    prisma,
    new LtiServicesClient(new LtiKeysService(config)),
  );
  const queue = { add: () => Promise.resolve({}) } as unknown as Queue;
  return {
    events: new LearningEventsService(
      prisma,
      xapi,
      scores,
      queue,
      new GamificationService(prisma),
    ),
    xapi,
    scores,
  };
}
