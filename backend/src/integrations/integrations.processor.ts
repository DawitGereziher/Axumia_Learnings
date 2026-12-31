import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { workerOptions } from '../config/app-role';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Job, Queue } from 'bullmq';
import {
  JOB_INTEGRATIONS_DRAIN,
  JOB_INTEGRATIONS_SWEEP,
  QUEUE_INTEGRATIONS,
} from '../queue/queue.constants';
import { LtiScoresService } from '../lti/lti-scores.service';
import { LtiLaunchService } from '../lti/lti-launch.service';
import { XapiService } from './xapi.service';

/** The only consumer of the `integrations` queue: sends xAPI statements and LTI scores. */
@Processor(QUEUE_INTEGRATIONS, workerOptions({ concurrency: 1 }))
export class IntegrationsProcessor extends WorkerHost {
  private readonly logger = new Logger(IntegrationsProcessor.name);

  constructor(
    private readonly xapi: XapiService,
    private readonly scores: LtiScoresService,
    private readonly launches: LtiLaunchService,
  ) {
    super();
  }

  async process(job: Job): Promise<unknown> {
    switch (job.name) {
      case JOB_INTEGRATIONS_DRAIN:
        return this.drain();
      case JOB_INTEGRATIONS_SWEEP: {
        const result = await this.drain();
        await this.launches.purgeExpired();
        return result;
      }
      default:
        this.logger.warn(
          `Ignoring unknown job ${job.name} on the integrations queue`,
        );
        return null;
    }
  }

  private async drain() {
    const statements = await this.xapi.forward();
    const scores = await this.scores.drain();
    return { statements, scores };
  }
}

/** Every minute: retry anything waiting and clear expired LTI launch records. */
@Injectable()
export class IntegrationsScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(IntegrationsScheduler.name);

  constructor(@InjectQueue(QUEUE_INTEGRATIONS) private readonly queue: Queue) {}

  async onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return;
    try {
      await this.queue.upsertJobScheduler(
        'integrations-sweep',
        { every: 60 * 1000 },
        {
          name: JOB_INTEGRATIONS_SWEEP,
          opts: {
            removeOnComplete: { count: 20 },
            removeOnFail: { count: 50 },
            attempts: 1,
          },
        },
      );
    } catch (err) {
      this.logger.warn(
        `Could not schedule integrations jobs (is Redis up?): ${(err as Error).message}`,
      );
    }
  }
}
