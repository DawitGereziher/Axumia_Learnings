import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { QUEUE_PAYOUTS } from '../queue/queue.constants';
import { FINANCE_JOBS } from './finance.constants';

/**
 * Registers the recurring finance jobs once per deployment (job schedulers are idempotent, so
 * every replica can call this safely). Times are Addis Ababa time.
 */
@Injectable()
export class FinanceScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(FinanceScheduler.name);

  constructor(@InjectQueue(QUEUE_PAYOUTS) private readonly queue: Queue) {}

  async onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return;
    try {
      // The old registration used a repeatable job with this id; replace it with a scheduler.
      await this.queue
        .removeRepeatable(
          FINANCE_JOBS.CLEANUP_ABANDONED,
          { every: 30 * 60 * 1000 },
          'cleanup_abandoned_singleton',
        )
        .catch(() => false);

      const keep = {
        removeOnComplete: { count: 20 },
        removeOnFail: { count: 50 },
      };
      await this.queue.upsertJobScheduler(
        'finance-expire-checkouts',
        { every: 5 * 60 * 1000 },
        {
          name: FINANCE_JOBS.CLEANUP_ABANDONED,
          opts: keep,
        },
      );
      await this.queue.upsertJobScheduler(
        'finance-release-earnings',
        { every: 15 * 60 * 1000 },
        {
          name: FINANCE_JOBS.RELEASE_EARNINGS,
          opts: keep,
        },
      );
      await this.queue.upsertJobScheduler(
        'finance-daily-reconciliation',
        { pattern: '0 2 * * *', tz: 'Africa/Addis_Ababa' },
        {
          name: FINANCE_JOBS.RECONCILE,
          data: { trigger: 'schedule' },
          opts: { ...keep, attempts: 1 },
        },
      );
      this.logger.log('Finance jobs scheduled');
    } catch (err) {
      this.logger.warn(
        `Could not schedule finance jobs (is Redis up?): ${(err as Error).message}`,
      );
    }
  }
}
