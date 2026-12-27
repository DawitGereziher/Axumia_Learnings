import { Controller, Get, HttpCode, HttpStatus, Res } from '@nestjs/common';
import type { Response } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { QUEUE_NOTIFICATIONS } from '../queue/queue.constants';
import { Public } from '../identity/identity.decorators';
import { appRole } from '../config/app-role';

type DependencyStatus = 'connected' | 'error';

/**
 * Health endpoints (excluded from the /api prefix):
 *   GET /health/live   liveness  — the process is running; never touches dependencies,
 *                                  so a slow database does not get healthy pods restarted.
 *   GET /health/ready  readiness — database and Redis reachable. Responds 503 when one is
 *                                  down so load balancers and Kubernetes stop sending traffic.
 *   GET /health        alias of /health/ready for existing callers.
 */
@Public()
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(QUEUE_NOTIFICATIONS)
    private readonly notificationsQueue: Queue,
  ) {}

  @Get('live')
  @HttpCode(HttpStatus.OK)
  live() {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime_s: Math.floor(process.uptime()),
    };
  }

  @Get('ready')
  ready(@Res({ passthrough: true }) res: Response) {
    return this.readiness(res);
  }

  @Get()
  check(@Res({ passthrough: true }) res: Response) {
    return this.readiness(res);
  }

  private async readiness(res: Response) {
    const start = Date.now();
    const [database, redis] = await Promise.all([
      this.checkDatabase(),
      this.checkRedis(),
    ]);
    const ready = database === 'connected' && redis === 'connected';

    res.status(ready ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return {
      status: ready ? 'ok' : 'unavailable',
      timestamp: new Date().toISOString(),
      uptime_s: Math.floor(process.uptime()),
      latency_ms: Date.now() - start,
      services: { database, redis },
      role: appRole(),
      version: process.env.npm_package_version ?? '0.0.1',
    };
  }

  private async checkDatabase(): Promise<DependencyStatus> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return 'connected';
    } catch {
      return 'error';
    }
  }

  private async checkRedis(): Promise<DependencyStatus> {
    try {
      await withTimeout(this.notificationsQueue.getJobCounts(), 2000);
      return 'connected';
    } catch {
      return 'error';
    }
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
      (e: unknown) => {
        clearTimeout(timer);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}
