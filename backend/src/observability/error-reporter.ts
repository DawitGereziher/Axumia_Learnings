import * as Sentry from '@sentry/node';
import { appMetrics } from './metrics';
import { currentRequestId } from './request-context';
import { redact, redactValue } from './redact';

/**
 * Error tracking. Off unless SENTRY_DSN is set; any Sentry-compatible service works (Sentry,
 * GlitchTip, self-hosted Sentry). Only unexpected errors are sent: HTTP 5xx answers, queue jobs
 * that failed for the last time, and crashes. Expected answers such as 404 or 403 are not.
 *
 * What is sent: the error, its stack, the route pattern, the request ID and the signed-in user's
 * ID. What is never sent: request bodies, cookies, headers, query strings, IP addresses, emails.
 */
let enabled = false;

export interface ErrorContext {
  source: 'http' | 'queue' | 'process' | 'client';
  route?: string;
  method?: string;
  userId?: string;
  queue?: string;
  job?: string;
}

export function initErrorReporting(
  env: Record<string, string | undefined> = process.env,
) {
  const dsn = env.SENTRY_DSN;
  if (!dsn || enabled) return enabled;
  Sentry.init({
    dsn,
    environment: env.SENTRY_ENVIRONMENT || env.NODE_ENV || 'development',
    release: env.APP_VERSION || undefined,
    sendDefaultPii: false,
    // Errors only; tracing stays off until there is a backend to send traces to.
    tracesSampleRate: 0,
    defaultIntegrations: false,
    integrations: [
      Sentry.linkedErrorsIntegration(),
      Sentry.dedupeIntegration(),
      Sentry.functionToStringIntegration(),
    ],
    beforeSend(event) {
      return scrubEvent(event);
    },
    beforeBreadcrumb() {
      // Breadcrumbs collect console lines and URLs, which can hold personal data.
      return null;
    },
  });
  enabled = true;
  return enabled;
}

/** Removes everything that could identify a person or leak a secret, keeps what helps debugging. */
export function scrubEvent<T extends Sentry.ErrorEvent>(event: T): T {
  delete event.request;
  delete event.breadcrumbs;
  if (event.user)
    event.user = event.user.id ? { id: event.user.id } : undefined;
  if (event.message) event.message = redact(event.message);
  for (const ex of event.exception?.values ?? []) {
    if (ex.value) ex.value = redact(ex.value);
  }
  if (event.extra)
    event.extra = redactValue(event.extra) as Record<string, unknown>;
  return event;
}

export function reportError(error: unknown, context: ErrorContext) {
  appMetrics.errorsReported.inc({ source: context.source });
  if (!enabled) return;
  Sentry.withScope((scope) => {
    const requestId = currentRequestId();
    scope.setTag('source', context.source);
    if (requestId) scope.setTag('request_id', requestId);
    if (context.route) scope.setTag('route', context.route);
    if (context.method) scope.setTag('method', context.method);
    if (context.queue) scope.setTag('queue', context.queue);
    if (context.job) scope.setTag('job', context.job);
    if (context.userId) scope.setUser({ id: context.userId });
    Sentry.captureException(error);
  });
}

export interface ClientErrorReport {
  platform: string;
  kind: string;
  message: string;
  stack?: string;
  where?: string;
  release?: string;
  environment?: string;
}

/**
 * An error the web or phone app reported (see ClientErrorsController). Sent as an exception of
 * the client's own type with the client's stack, tagged by platform so it can be filtered apart
 * from the API's errors. The caller has already removed personal data from message and stack.
 */
export function reportClientError(report: ClientErrorReport) {
  appMetrics.errorsReported.inc({ source: 'client' });
  if (!enabled) return;
  const error = new Error(report.message);
  error.name = report.kind;
  error.stack = report.stack
    ? `${report.kind}: ${report.message}\n${report.stack}`
    : `${report.kind}: ${report.message}`;
  Sentry.withScope((scope) => {
    scope.setTag('source', 'client');
    scope.setTag('platform', report.platform);
    if (report.where) scope.setTag('where', report.where);
    if (report.release) scope.setTag('client_release', report.release);
    if (report.environment)
      scope.setTag('client_environment', report.environment);
    // One issue per type and place, however the message varies (ids, counts)
    scope.setFingerprint([
      'client',
      report.platform,
      report.kind,
      report.where ?? '',
    ]);
    Sentry.captureException(error);
  });
}

/** Waits for queued reports to be sent, e.g. before the process exits. */
export async function flushErrorReports(timeoutMs = 2000) {
  if (enabled) await Sentry.flush(timeoutMs);
}
