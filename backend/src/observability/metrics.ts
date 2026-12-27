import {
  collectDefaultMetrics,
  Counter,
  Gauge,
  Histogram,
  Registry,
} from '@prometheus-io/client';
import { timingSafeEqual } from 'crypto';
import type { NextFunction, Request, Response } from 'express';

/**
 * Prometheus metrics for the API, served at GET /metrics.
 *
 * One registry for the whole process, so services can count events without injection:
 *   import { appMetrics } from '../observability/metrics';
 *   appMetrics.paymentVerifications.inc({ outcome: 'success' });
 *
 * Labels are always from a short fixed list (route patterns, never raw URLs or user IDs),
 * so the number of series stays small.
 */
export class AppMetrics {
  readonly registry = new Registry();

  readonly httpDuration = new Histogram({
    name: 'http_request_duration_seconds',
    help: 'Time to answer an HTTP request, by route pattern and status code',
    labelNames: ['method', 'route', 'status'] as const,
    buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    registers: [this.registry],
  });

  readonly httpInFlight = new Gauge({
    name: 'http_requests_in_flight',
    help: 'HTTP requests being answered right now',
    registers: [this.registry],
  });

  readonly errorsReported = new Counter({
    name: 'app_errors_total',
    help: 'Unexpected server errors (HTTP 5xx answers and crashes), by where they happened',
    labelNames: ['source'] as const,
    registers: [this.registry],
  });

  readonly clientErrors = new Counter({
    name: 'client_errors_total',
    help: 'Errors the web and phone apps reported (POST /api/telemetry/client-errors), by platform',
    labelNames: ['platform'] as const,
    registers: [this.registry],
  });

  readonly pushNotifications = new Counter({
    name: 'push_notifications_total',
    help: 'Push notifications by outcome: sent, failed, unregistered (device removed), error',
    labelNames: ['outcome'] as const,
    registers: [this.registry],
  });

  readonly emailsSkipped = new Counter({
    name: 'notification_emails_skipped_total',
    help: 'Notification emails not sent because the person turned that category off',
    labelNames: ['category'] as const,
    registers: [this.registry],
  });

  readonly paymentVerifications = new Counter({
    name: 'payment_verifications_total',
    help: 'Answers from Chapa when a payment is checked: success, failed, mismatch (amount, currency or reference wrong), pending, error',
    labelNames: ['outcome'] as const,
    registers: [this.registry],
  });

  readonly paymentWebhooks = new Counter({
    name: 'payment_webhooks_total',
    help: 'Chapa webhook calls by what was done with them',
    labelNames: ['outcome'] as const,
    registers: [this.registry],
  });

  readonly queueJobs = new Gauge({
    name: 'queue_jobs',
    help: 'Background jobs per queue and state (waiting, active, delayed, failed)',
    labelNames: ['queue', 'state'] as const,
    registers: [this.registry],
  });

  private defaultsOn = false;

  /** Process metrics (CPU, memory, event-loop lag, GC); once per process. */
  enableProcessMetrics() {
    if (this.defaultsOn) return;
    this.defaultsOn = true;
    collectDefaultMetrics({ register: this.registry });
  }
}

export const appMetrics = new AppMetrics();

/**
 * Who may read /metrics. With METRICS_TOKEN set, the scraper must send it as a bearer token.
 * Without it, the endpoint is open outside production and switched off (404) in production,
 * because the numbers describe the business (payments, sign-ups) and the infrastructure.
 */
export function metricsAccess(
  authorization: string | undefined,
  env: Record<string, string | undefined> = process.env,
): 'allow' | 'deny' | 'off' {
  const token = env.METRICS_TOKEN;
  if (!token) return env.NODE_ENV === 'production' ? 'off' : 'allow';
  const match = /^Bearer\s+(.+)$/i.exec(authorization ?? '');
  if (!match) return 'deny';
  const given = Buffer.from(match[1].trim());
  const expected = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected)
    ? 'allow'
    : 'deny';
}

/** Express handler for GET /metrics. `beforeScrape` refreshes values read on demand (queues). */
export function metricsHandler(
  metrics: AppMetrics,
  beforeScrape?: () => Promise<void>,
) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' || req.path !== '/') return next();
    const access = metricsAccess(req.headers.authorization);
    if (access === 'off') {
      res.status(404).end();
      return;
    }
    if (access === 'deny') {
      res.setHeader('WWW-Authenticate', 'Bearer');
      res.status(401).end();
      return;
    }
    try {
      if (beforeScrape) await beforeScrape();
      res.setHeader('Content-Type', metrics.registry.contentType);
      res.setHeader('Cache-Control', 'no-store');
      res.send(await metrics.registry.metrics());
    } catch (err) {
      next(err);
    }
  };
}
