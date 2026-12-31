import { Processor, WorkerHost, InjectQueue } from '@nestjs/bullmq';
import { workerOptions } from '../config/app-role';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Job, Queue } from 'bullmq';
import { QUEUE_HELP_SESSIONS } from '../queue/queue.constants';
import { FINANCE_JOBS } from '../finance/finance.constants';
import { HelpRequestsService } from './help-requests.service';

/** Consumer of the `help-sessions` queue: confirms sessions the student left unanswered. */
@Processor(QUEUE_HELP_SESSIONS, workerOptions())
export class HelpSessionsProcessor extends WorkerHost {
  private readonly logger = new Logger(HelpSessionsProcessor.name);

  constructor(private readonly helpRequests: HelpRequestsService) {
    super();
  }

  async process(job: Job): Promise<unknown> {
    if (job.name !== FINANCE_JOBS.AUTO_CONFIRM_HELP_SESSIONS) {
      this.logger.warn(
        `Ignoring unknown job ${job.name} on the help-sessions queue`,
      );
      return null;
    }
    return { confirmed: await this.helpRequests.autoConfirmDue() };
  }
}

/** Registers the auto-confirm job once per deployment (idempotent across replicas). */
@Injectable()
export class HelpSessionsScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(HelpSessionsScheduler.name);

  constructor(
    @InjectQueue(QUEUE_HELP_SESSIONS) private readonly queue: Queue,
  ) {}

  async onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return;
    try {
      await this.queue.upsertJobScheduler(
        'help-sessions-auto-confirm',
        { every: 15 * 60 * 1000 },
        {
          name: FINANCE_JOBS.AUTO_CONFIRM_HELP_SESSIONS,
          opts: {
            removeOnComplete: { count: 20 },
            removeOnFail: { count: 50 },
          },
        },
      );
    } catch (err) {
      this.logger.warn(
        `Could not schedule help-session auto-confirm: ${(err as Error).message}`,
      );
    }
  }
}
