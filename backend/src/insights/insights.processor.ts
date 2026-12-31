import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Job, Queue } from 'bullmq';
import { workerOptions } from '../config/app-role';
import { JOB_INSIGHTS_DAILY, QUEUE_INSIGHTS } from '../queue/queue.constants';
import { MetricsService } from './metrics.service';
import { NudgesService } from './nudges.service';

/** Consumer of the `insights` queue: once a day, totals, then reminders. */
@Processor(QUEUE_INSIGHTS, workerOptions())
export class InsightsProcessor extends WorkerHost {
  private readonly logger = new Logger(InsightsProcessor.name);

  constructor(
    private readonly metrics: MetricsService,
    private readonly nudges: NudgesService,
  ) {
    super();
  }

  async process(job: Job): Promise<unknown> {
    if (job.name !== JOB_INSIGHTS_DAILY) {
      this.logger.warn(
        `Ignoring unknown job ${job.name} on the insights queue`,
      );
      return null;
    }
    const now = new Date();
    const totals = await this.metrics.computeRecent(now);
    const reminded = await this.nudges.remindLearners(now);
    const digest = await this.nudges.digestForManagers(now);
    return { ...totals, ...reminded, ...digest };
  }
}

/** Registers the daily job once per deployment (idempotent across replicas). */
@Injectable()
export class InsightsScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(InsightsScheduler.name);

  constructor(@InjectQueue(QUEUE_INSIGHTS) private readonly queue: Queue) {}

  async onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return;
    try {
      await this.queue.upsertJobScheduler(
        'insights-daily',
        // 10:00 in Addis Ababa: after the night's totals, at a time a reminder is welcome
        { pattern: '0 10 * * *', tz: 'Africa/Addis_Ababa' },
        {
          name: JOB_INSIGHTS_DAILY,
          opts: {
            removeOnComplete: { count: 30 },
            removeOnFail: { count: 30 },
          },
        },
      );
    } catch (err) {
      this.logger.warn(
        `Could not schedule the daily insights job: ${(err as Error).message}`,
      );
    }
  }
}
