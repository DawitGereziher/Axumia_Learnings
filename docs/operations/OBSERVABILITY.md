# Logging, metrics and error tracking

How to see what the API is doing in production, find the log lines behind a user's problem, and get told when
something breaks. Code: `backend/src/observability/`.

## Request IDs

Every HTTP request gets an ID:

- If the caller sends `X-Request-Id` (a load balancer, the mobile app, a partner) and it is 8–128 characters of
  letters, digits and `-_.:`, that ID is kept. Anything else is replaced, so nobody can forge log lines through it.
- Otherwise the API makes a UUID.
- The ID is returned in the `X-Request-Id` response header (browsers can read it), in every error body as
  `requestId`, and on every log line written while the request is served, including D-auth's.

When a user reports a problem, ask for the reference shown with the error, or read it from the response, and
search the log store for `requestId`.

## Logs

| Setting | Values | Default |
|---|---|---|
| `LOG_FORMAT` | `json` (one JSON object per line) or `pretty` (readable, coloured) | `json` in production, `pretty` elsewhere |
| `LOG_LEVEL` | `verbose`, `debug`, `info`, `warn`, `error` | `info` |
| `SERVICE_NAME` | added to every line | `axumia-api` |
| `APP_VERSION` | added to every line and error report, e.g. the git commit | none |

A JSON line looks like this:

```json
{"time":"2026-12-27T13:06:46.121Z","level":"info","service":"axumia-api","env":"production","context":"http","msg":"GET /api/courses/:slug 404","requestId":"bc322438-c4f2-488b-bfeb-9403743e3cbd","method":"GET","route":"/api/courses/:slug","status":404,"durationMs":22}
```

- `context` is the part of the code that wrote the line (`PaymentsService`, `Queue`, `http`, …). `console.*` calls
  from D-auth and older code are captured with `context: "console"`, so every line is JSON.
- `err` holds an error's stack; `data` holds any other value passed to the logger.
- One **access line** (`context: "http"`) per request: method, route pattern, status, time taken, and the
  signed-in user's ID. Health checks and `/metrics` are not logged unless they fail. Client errors (4xx except 404)
  are `warn`, server errors (5xx) are `error`.
- Errors go to stderr, everything else to stdout. Kubernetes collects both; ship them to a log store (Grafana Loki,
  Elasticsearch, Cloud Logging, Better Stack) and set its retention to **30 days or less**.

### What is never logged

Request and response bodies, query strings, cookies, headers, IP addresses and email addresses are not written by
the observability code. As a safety net, every message and value passes through `redact()`, which removes bearer
tokens, JSON web tokens, `password=`/`token=`/`secret=`-style pairs and signed-link signatures, and shortens email
addresses to `a***@domain`. Fields named like secrets (`password`, `token`, `authorization`, `cookie`, `fayda`,
`tin`, card and account numbers) are replaced with `[redacted]`. Don't rely on this: never log personal data on
purpose. The log entry is in `docs/privacy/DATA_MAP.md`.

## Error tracking

Set `SENTRY_DSN` to turn it on (Sentry, self-hosted Sentry or GlitchTip all accept it). `SENTRY_ENVIRONMENT`
names the environment (defaults to `NODE_ENV`).

Sent: HTTP 500 answers (not 503, which readiness already reports, and not 4xx), queue jobs that failed their last
attempt, unhandled promise rejections, crashes and start-up failures. Each report carries the route pattern, method,
request ID, queue and job name, and the user's ID.

Not sent: request data, cookies, headers, breadcrumbs (they collect console lines and URLs), IP addresses, emails.
Error messages are redacted the same way as logs. The service is listed as a processor in
`docs/privacy/DATA_MAP.md`; it needs a data processing agreement before you switch it on.

### Errors from the web and phone apps

The web app (React error boundary, uncaught errors and rejected promises) and the phone app
(Flutter and Dart errors) send what they can't recover from to `POST /api/telemetry/client-errors`.
The API logs each one as a `client error` warning, counts it in `client_errors_total{platform}`
(`web`, `android`, `ios`) and, when `SENTRY_DSN` is set, sends it to error tracking tagged
`source:client` and `platform`, grouped by error type and place. A report holds the error type,
message, stack, the route pattern or screen (ids replaced) and the app version; the API removes
emails, tokens and query strings before logging. The endpoint is open (a crash can happen before
sign-in), takes at most 30 reports a minute from one address, and each page or app session sends
at most a handful.

## Metrics

`GET /metrics` serves Prometheus text format.

| Who can read it | |
|---|---|
| `METRICS_TOKEN` set (32+ characters) | only with `Authorization: Bearer <METRICS_TOKEN>` |
| no token, outside production | anyone (local development) |
| no token, production | nobody: answers 404 |

| Metric | Labels | Meaning |
|---|---|---|
| `http_request_duration_seconds` (histogram) | `method`, `route`, `status` | time to answer; `_count` is the number of requests |
| `http_requests_in_flight` | | requests being answered now |
| `app_errors_total` | `source` (`http`, `queue`, `process`) | unexpected errors, the same ones sent to error tracking |
| `payment_verifications_total` | `outcome` (`success`, `failed`, `mismatch`, `pending`, `error`) | Chapa's answers when a payment is checked; `mismatch` means the amount, currency or reference was wrong |
| `payment_webhooks_total` | `outcome` (`settled`, `already_paid`, `not_found`, `ignored`, `rejected`, `error`, …) | what was done with each Chapa webhook; `rejected` is a bad signature |
| `push_notifications_total` | `outcome` (`sent`, `failed`, `unregistered`, `error`) | push notifications to phones; `unregistered` means the app was removed and the device was forgotten |
| `notification_emails_skipped_total` | `category` | notification emails not sent because the person turned that kind off |
| `queue_jobs` | `queue`, `state` (`waiting`, `active`, `delayed`, `failed`) | background jobs, read from Redis at each scrape |
| `process_*`, `nodejs_*` | | CPU, memory, event-loop lag, garbage collection |

`route` is always the route pattern (`/api/courses/:slug`), `not_found` or `other`, never a raw URL, so IDs and
tokens never become labels.

### Kubernetes

- `k8s/backend.yaml` has `prometheus.io/*` annotations for annotation-based scraping (add the bearer token in the
  scrape job).
- `k8s/monitoring.yaml` has a `ServiceMonitor` (reads `METRICS_TOKEN` from `ethiolearn-secrets`) and a
  `PrometheusRule` with the alerts below, for clusters running the Prometheus Operator.
- `LOG_FORMAT=json` is in `k8s/configmap-secrets.yaml`; `METRICS_TOKEN` and `SENTRY_DSN` belong in the Secret.

### Alerts (`k8s/monitoring.yaml`)

| Alert | Fires when | First thing to check |
|---|---|---|
| AxumiaApiDown (critical) | no pod answered a scrape for 5 minutes | `kubectl get pods -n ethiolearn`, readiness (`/health/ready`) |
| AxumiaHighErrorRate (critical) | over 2% of requests are 5xx for 10 minutes | error tracking; log lines with `level: error` |
| AxumiaSlowRequests | 95th percentile over 2 s for 15 minutes | which `route` is slow; database load |
| AxumiaQueueBacklog | a queue has 500+ waiting jobs for 15 minutes | workers running? Redis healthy? Admin → queues |
| AxumiaJobsFailing | 10+ jobs failed for good in 30 minutes | `context: "Queue"` log lines; the job's error |
| AxumiaPaymentMismatch (critical) | Chapa reported a wrong amount, currency or reference | `SECURITY:` log lines from `PaymentsService`; the transaction in the admin finance view |
| AxumiaWebhookSignatureFailures | 5+ webhooks with a bad signature in 15 minutes | `CHAPA_WEBHOOK_SECRET` matches the Chapa dashboard |
| AxumiaEventLoopLag | the event loop blocked over 0.5 s for 10 minutes | CPU limits; a slow synchronous task |

Route the critical alerts to a phone (PagerDuty, Opsgenie, Grafana OnCall, or Telegram through Alertmanager) and the
rest to a chat channel.

## Not built yet

- Distributed tracing (OpenTelemetry): the request ID covers one service today; tracing is worth adding when the
  workers run as their own deployment (checklist part 3).
- Web and mobile error tracking: the web app and the Flutter app don't report their own crashes yet (parts 7 and 10).
