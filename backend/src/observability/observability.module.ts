import {
  Global,
  Injectable,
  Logger,
  Module,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { DiscoveryModule, DiscoveryService, ModuleRef } from '@nestjs/core';
import { getQueueToken, WorkerHost } from '@nestjs/bullmq';
import type { Job, Queue, Worker } from 'bullmq';
import { ALL_QUEUES } from '../queue/queue.constants';
import { appMetrics } from './metrics';
import { reportError } from './error-reporter';
import { ClientErrorsController } from './client-errors.controller';

const QUEUE_STATES = ['waiting', 'active', 'delayed', 'failed'] as const;

/** Reads job counts for the `queue_jobs` gauge when Prometheus scrapes /metrics. */
@Injectable()
export class QueueMetricsService {
  constructor(private readonly moduleRef: ModuleRef) {}

  async refresh(timeoutMs = 2000): Promise<void> {
    await Promise.all(
      ALL_QUEUES.map(async (name) => {
        const queue = this.moduleRef.get<Queue>(getQueueToken(name), {
          strict: false,
        });
        try {
          const counts = await withTimeout(
            queue.getJobCounts(...QUEUE_STATES),
            timeoutMs,
          );
          for (const state of QUEUE_STATES) {
            appMetrics.queueJobs.set(
              { queue: name, state },
              counts[state] ?? 0,
            );
          }
        } catch {
          // Redis unreachable: leave the last values; readiness reports the outage.
        }
      }),
    );
  }
}

/**
 * Watches every queue worker in this process. A job that fails its last attempt is logged as an
 * error and sent to error tracking; earlier attempts are logged as warnings (they will be retried).
 */
@Injectable()
export class WorkerObserver implements OnApplicationBootstrap {
  private readonly logger = new Logger('Queue');

  constructor(private readonly discovery: DiscoveryService) {}

  onApplicationBootstrap() {
    for (const wrapper of this.discovery.getProviders()) {
      const instance = wrapper.instance as unknown;
      if (!(instance instanceof WorkerHost)) continue;
      let worker: Worker | undefined;
      try {
        worker = (instance as WorkerHost<Worker>).worker;
      } catch {
        continue; // worker not created (e.g. workers switched off in this process)
      }
      if (!worker) continue;
      this.watch(worker);
    }
  }

  private watch(worker: Worker) {
    const queue = worker.name;
    worker.on('failed', (job: Job | undefined, error: Error) => {
      const attempts = job?.opts?.attempts ?? 1;
      const final = !job || job.attemptsMade >= attempts;
      const where = `${queue}/${job?.name ?? 'unknown'} job ${job?.id ?? '?'}`;
      if (final) {
        this.logger.error(
          `${where} failed after ${job?.attemptsMade ?? 1} attempt(s): ${error.message}`,
          error.stack,
        );
        reportError(error, { source: 'queue', queue, job: job?.name });
      } else {
        this.logger.warn(
          `${where} failed attempt ${job.attemptsMade} of ${attempts}, will retry: ${error.message}`,
        );
      }
    });
    worker.on('error', (error: Error) => {
      this.logger.error(`${queue} worker error: ${error.message}`, error.stack);
    });
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}

@Global()
@Module({
  imports: [DiscoveryModule],
  controllers: [ClientErrorsController],
  providers: [QueueMetricsService, WorkerObserver],
  exports: [QueueMetricsService],
})
export class ObservabilityModule {}
