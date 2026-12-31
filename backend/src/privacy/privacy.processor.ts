import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { workerOptions } from '../config/app-role';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Job, Queue } from 'bullmq';
import { QUEUE_PRIVACY } from '../queue/queue.constants';
import { PRIVACY_JOBS } from './privacy.constants';
import { RetentionService } from './retention/retention.service';
import { AccountDeletionService } from './deletion/account-deletion.service';
import { AgeGateService } from './age/age-gate.service';

/** The only consumer of the `privacy` queue. */
@Processor(QUEUE_PRIVACY, workerOptions({ concurrency: 1 }))
export class PrivacyProcessor extends WorkerHost {
  private readonly logger = new Logger(PrivacyProcessor.name);

  constructor(
    private readonly retention: RetentionService,
    private readonly deletion: AccountDeletionService,
    private readonly ageGate: AgeGateService,
  ) {
    super();
  }

  async process(job: Job): Promise<unknown> {
    switch (job.name) {
      case PRIVACY_JOBS.DAILY: {
        const promoted = await this.ageGate.promoteComingOfAge();
        const retention = await this.retention.run();
        const erasure = await this.deletion.eraseDue();
        const report = { promoted, retention, erasure };
        this.logger.log(`Privacy daily run: ${JSON.stringify(report)}`);
        return report;
      }
      case PRIVACY_JOBS.ERASE_DUE:
        return this.deletion.eraseDue();
      default:
        this.logger.warn(
          `Ignoring unknown job ${job.name} on the privacy queue`,
        );
        return null;
    }
  }
}

/** Daily at 03:00 Addis Ababa time, after the finance jobs at 02:00. */
@Injectable()
export class PrivacyScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(PrivacyScheduler.name);

  constructor(@InjectQueue(QUEUE_PRIVACY) private readonly queue: Queue) {}

  async onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return;
    try {
      await this.queue.upsertJobScheduler(
        'privacy-daily',
        { pattern: '0 3 * * *', tz: 'Africa/Addis_Ababa' },
        {
          name: PRIVACY_JOBS.DAILY,
          opts: {
            removeOnComplete: { count: 30 },
            removeOnFail: { count: 60 },
            attempts: 2,
          },
        },
      );
    } catch (err) {
      this.logger.warn(
        `Could not schedule privacy jobs (is Redis up?): ${(err as Error).message}`,
      );
    }
  }
}
