import { Processor, WorkerHost } from '@nestjs/bullmq';
import { workerOptions } from '../config/app-role';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { QUEUE_PAYOUTS } from '../queue/queue.constants';
import { FINANCE_JOBS } from './finance.constants';
import { SettlementService } from './settlement/settlement.service';
import { ReconciliationService } from './reconciliation/reconciliation.service';

/** The only consumer of the `payouts` queue: recurring finance work. */
@Processor(QUEUE_PAYOUTS, workerOptions())
export class FinanceProcessor extends WorkerHost {
  private readonly logger = new Logger(FinanceProcessor.name);

  constructor(
    private readonly settlement: SettlementService,
    private readonly reconciliation: ReconciliationService,
  ) {
    super();
  }

  async process(job: Job): Promise<unknown> {
    switch (job.name) {
      case FINANCE_JOBS.CLEANUP_ABANDONED:
        return this.settlement.expireAbandonedCheckouts();
      case FINANCE_JOBS.RELEASE_EARNINGS:
        return { released: await this.settlement.releaseDue() };
      case FINANCE_JOBS.RECONCILE: {
        const run = await this.reconciliation.run('schedule');
        return { runId: run.id, summary: run.summary };
      }
      default:
        this.logger.warn(
          `Ignoring unknown job ${job.name} on the payouts queue`,
        );
        return null;
    }
  }
}
