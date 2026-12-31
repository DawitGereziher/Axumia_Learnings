import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Job, Queue } from 'bullmq';
import { workerOptions } from '../config/app-role';
import { JOB_REACH_REMINDERS, QUEUE_REACH } from '../queue/queue.constants';
import { ReachService } from './reach.service';

/** Consumer of the `reach` queue: review reminders by Telegram and SMS, once an hour. */
@Processor(QUEUE_REACH, workerOptions())
export class ReachProcessor extends WorkerHost {
  private readonly logger = new Logger(ReachProcessor.name);

  constructor(private readonly reach: ReachService) {
    super();
  }

  async process(job: Job): Promise<unknown> {
    if (job.name !== JOB_REACH_REMINDERS) {
      this.logger.warn(`Ignoring unknown job ${job.name} on the reach queue`);
      return null;
    }
    return this.reach.sendReminders();
  }
}

/** Registers the hourly reminder job once per deployment (idempotent across replicas). */
@Injectable()
export class ReachScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(ReachScheduler.name);

  constructor(@InjectQueue(QUEUE_REACH) private readonly queue: Queue) {}

  async onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return;
    try {
      await this.queue.upsertJobScheduler(
        'reach-reminders',
        // A minute past each hour, so the hour a learner chose has started everywhere
        { pattern: '1 * * * *', tz: 'Africa/Addis_Ababa' },
        {
          name: JOB_REACH_REMINDERS,
          opts: {
            removeOnComplete: { count: 48 },
            removeOnFail: { count: 50 },
          },
        },
      );
    } catch (err) {
      this.logger.warn(
        `Could not schedule review reminders: ${(err as Error).message}`,
      );
    }
  }
}
