import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { workerOptions } from '../config/app-role';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Job, Queue } from 'bullmq';
import {
  JOB_BOOKINGS_AUTO_COMPLETE,
  QUEUE_BOOKINGS,
} from '../queue/queue.constants';
import { BookingsService } from './bookings.service';

/** Consumer of the `bookings` queue: completes sessions that ended without a problem. */
@Processor(QUEUE_BOOKINGS, workerOptions())
export class BookingsProcessor extends WorkerHost {
  private readonly logger = new Logger(BookingsProcessor.name);

  constructor(private readonly bookings: BookingsService) {
    super();
  }

  async process(job: Job): Promise<unknown> {
    if (job.name !== JOB_BOOKINGS_AUTO_COMPLETE) {
      this.logger.warn(
        `Ignoring unknown job ${job.name} on the bookings queue`,
      );
      return null;
    }
    return { completed: await this.bookings.autoCompleteDue() };
  }
}

/** Registers the auto-complete job once per deployment (idempotent across replicas). */
@Injectable()
export class BookingsScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(BookingsScheduler.name);

  constructor(@InjectQueue(QUEUE_BOOKINGS) private readonly queue: Queue) {}

  async onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return;
    try {
      await this.queue.upsertJobScheduler(
        'bookings-auto-complete',
        { every: 30 * 60 * 1000 },
        {
          name: JOB_BOOKINGS_AUTO_COMPLETE,
          opts: {
            removeOnComplete: { count: 20 },
            removeOnFail: { count: 50 },
          },
        },
      );
    } catch (err) {
      this.logger.warn(
        `Could not schedule booking auto-complete: ${(err as Error).message}`,
      );
    }
  }
}
