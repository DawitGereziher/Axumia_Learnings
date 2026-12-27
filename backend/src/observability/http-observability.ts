import type { NextFunction, Request, Response } from 'express';
import type { AppLogger } from './app-logger';
import type { AppMetrics } from './metrics';
import { resolveRequestId, runWithContext } from './request-context';

/** Paths polled by Kubernetes and Prometheus; not worth a log line each time. */
const QUIET_PATHS = new Set([
  '/health',
  '/health/live',
  '/health/ready',
  '/metrics',
]);

/** Paths answered by plain middleware rather than a Nest or D-auth route. */
const FIXED_PATHS = new Set(['/metrics', '/api/openapi.json']);

/** The route pattern (`/api/courses/:id`), never the raw URL, so IDs and tokens stay out of labels. */
export function routeLabel(
  req: Request,
  status: number,
  path?: string,
): string {
  const route = (req as Request & { route?: unknown }).route as
    { path?: unknown } | undefined;
  if (route && typeof route.path === 'string') {
    return `${req.baseUrl || ''}${route.path}` || '/';
  }
  if (path && FIXED_PATHS.has(path)) return path;
  return status === 404 ? 'not_found' : 'other';
}

/**
 * First middleware of the API:
 *   - gives the request an ID (the caller's `X-Request-Id` when it is safe, otherwise a new UUID),
 *     returns it in the `X-Request-Id` response header and keeps it in the request context so every
 *     log line written while serving the request carries it;
 *   - writes one access-log line when the response is sent: method, route pattern, status,
 *     duration and the signed-in user's ID (no query string, body, IP address or email);
 *   - records the duration in the `http_request_duration_seconds` histogram.
 */
export function httpObservability(logger: AppLogger, metrics: AppMetrics) {
  return (req: Request, res: Response, next: NextFunction) => {
    const requestId = resolveRequestId(req.headers['x-request-id']);
    // Read now: middleware mounted on a path (e.g. /metrics) rewrites req.path while it runs.
    const path = req.path;
    (req as Request & { id?: string }).id = requestId;
    req.headers['x-request-id'] = requestId;
    res.setHeader('X-Request-Id', requestId);

    const started = process.hrtime.bigint();
    metrics.httpInFlight.inc();
    let done = false;
    const finish = (aborted: boolean) => {
      if (done) return;
      done = true;
      metrics.httpInFlight.dec();
      const seconds = Number(process.hrtime.bigint() - started) / 1e9;
      const status = aborted && !res.headersSent ? 499 : res.statusCode;
      const route = routeLabel(req, status, path);
      metrics.httpDuration.observe(
        { method: req.method, route, status: String(status) },
        seconds,
      );
      if (QUIET_PATHS.has(path) && status < 500) return;
      const user = (req as Request & { user?: { id?: unknown } }).user;
      logger.event(
        status >= 500
          ? 'error'
          : status >= 400 && status !== 404
            ? 'warn'
            : 'log',
        'http',
        `${req.method} ${route} ${status}`,
        {
          requestId,
          method: req.method,
          route,
          status,
          durationMs: Math.round(seconds * 1000),
          ...(typeof user?.id === 'string' ? { userId: user.id } : {}),
          ...(aborted ? { aborted: true } : {}),
        },
      );
    };
    res.on('finish', () => finish(false));
    res.on('close', () => finish(!res.writableFinished));

    runWithContext({ requestId }, next);
  };
}
