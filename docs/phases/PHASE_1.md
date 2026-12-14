# Phase 1 — Release safety and configuration

Closes: R-01, R-02, R-03 (repository part), R-04, R-05, R-06, R-07, R-08, Q-04, Q-06, O-02 (probes).
Standards: OWASP ASVS 5.0 V13 (configuration), fail-secure defaults, 12-factor config, ISO 27001 A.8.32 (change management).

## Design decisions

### 1. One validated configuration schema (R-01, R-05, R-08)
* New `backend/src/config/env.validation.ts` validates `process.env` once, at boot, through `ConfigModule.forRoot({ validate })`.
  Uses `class-validator`/`class-transformer`, which the project already depends on. No new packages.
* Rules apply by environment:
  * **Always:** `DATABASE_URL`, `JWT_SECRET`; numeric ports and percentages are numbers in range.
  * **Production:** every secret the running code needs (`JWT_SECRET`, `CHAPA_SECRET_KEY`, `CHAPA_WEBHOOK_SECRET`,
    `CONTENT_SIGNATURE_SECRET`, `YOUTUBE_ENCRYPTION_SECRET`, `YOUTUBE_ENCRYPTION_SALT`, `ENCRYPTION_KEY`, `REDIS_HOST`,
    `FRONTEND_URL`, `API_PUBLIC_URL`) must be present, long enough, and must not look like a placeholder
    (`change-me`, `your-`, `mock`, `placeholder`, `example`, `REPLACE_ME`, Chapa `_TEST-` keys). `JWT_SECRET` ≥ 32 chars;
    `ENCRYPTION_KEY` exactly 64 hex chars; `INTERNAL_TEST_KEY` must be absent.
* The process exits with a clear list of problems instead of patching values in. The fallback injection in `main.ts` is removed.
* Pure function `validateEnv(raw)` so it is unit-tested without starting Nest.

### 2. Payments can never be mocked in production (R-01)
* New `payments/payment-mode.ts` exports `resolvePaymentMode(env)` → `'live' | 'mock'`.
  * Production → always `'live'` (config validation already guarantees a real key).
  * Elsewhere → `'mock'` when `PAYMENTS_MOCK_MODE=true` or the key is missing/placeholder, otherwise `'live'`.
* `PaymentsService.isMockMode()` delegates to it; the old branch that returned `true` in production is gone.
  A second guard throws `ServiceUnavailableException` if a mock path is ever reached with `NODE_ENV=production`.

### 3. Rate-limit bypass only for configured test runs (R-04)
* New `D-auth/utils/rateLimitBypass.js` with `createRateLimitBypass(env)` returning a `skip(req)` function.
  * No default key. Bypass is off unless `INTERNAL_TEST_KEY` is set (≥ 32 chars) **and** `NODE_ENV !== 'production'`.
  * Constant-time comparison.
* Used by D-auth's limiters and by the backend's `express-rate-limit` mounts, so there is one implementation.
* Regression scripts read the key from `INTERNAL_TEST_KEY` instead of a hard-coded string.

### 4. Database migrations instead of `db push` (R-02)
* `prisma/migrations/0_init` is a baseline generated from the current schema (verified: applying it to an empty
  database leaves no drift).
* `docker-compose.yml` runs `prisma migrate deploy` (never `db push --accept-data-loss`).
* `docs/operations/DATABASE_MIGRATIONS.md` explains the one-time step for databases created earlier with `db push`:
  `npx prisma migrate resolve --applied 0_init`, then `migrate deploy` from then on.
* The loose `session_monitoring_migration.sql` is removed; its tables are part of the baseline.
* `prisma.config.ts` no longer throws when `DATABASE_URL` is unset, so `prisma generate` works in CI and Docker builds.
* CI job with a Postgres service applies the migrations and fails if the schema and migrations drift.

### 5. Repository hygiene (R-03, R-07)
* Stop tracking: `D-auth/.env`, `D-auth/node_modules/` (1,140 files), `backend/dist/` (307 files), debug dumps
  (`*_errors*.txt`, `generate_error.txt`, `validate_error.txt`, `find_errors.js`, `dump_logs.js`, `tmp/`,
  `prisma.config.ts.bak`), and the unused `D-auth/modles/` duplicate.
* Add `D-auth/.env.example` and a root `.env.example` for Docker Compose.
* `k8s/configmap-secrets.yaml` keeps only non-secret config; secrets move to `k8s/secrets.example.yaml` with `REPLACE_ME`
  values (the app now refuses to start with them).
* Removing files from git does not remove them from history. **The owner must rotate `JWT_SECRET`** and any other
  value that was ever committed.

### 6. Queues and Redis (Q-04, Q-06)
* Two identical processors consumed the `notifications` queue. Keep the one in `NotificationsModule`, delete
  `queue/notifications.processor.ts`, and keep the re-throw so BullMQ retries failed jobs.
* One `buildRedisConnection(config)` helper used by BullMQ and the cache service, honouring `REDIS_PASSWORD`,
  `REDIS_USERNAME` and `REDIS_TLS`.

### 7. Health probes (O-02)
* `GET /health/live` → process is up (no dependencies).
* `GET /health/ready` → database and Redis reachable; responds **503** when either is down so Kubernetes stops routing.
* `GET /health` stays as an alias of `ready` for existing callers. K8s manifests use the new paths.

### 8. CI that can be trusted (R-06)
* Lock files regenerated so `npm ci` works for backend and web.
* Backend: `npm ci`, `prisma generate`, type check, lint **without** `--fix`, build, unit tests.
* Lint: rules that flag hundreds of existing `any` uses (`no-unsafe-*`) become warnings for now (ratchet in Phase 8);
  Prettier formatting is applied once in a separate, formatting-only commit.
* New jobs: D-auth unit tests (`node --test`, no new packages); migration drift check against Postgres 16.
* Docker image: `npm ci`, non-root `node` user, migrations not run by the app process.

## Tests
* `config/env.validation.spec.ts`: production rejects missing, short and placeholder secrets; accepts a valid set;
  development stays permissive; `INTERNAL_TEST_KEY` rejected in production.
* `payments/payment-mode.spec.ts`: production is always live; development mock rules.
* `payments/payments.service.spec.ts` (focused): mock fulfilment refused when `NODE_ENV=production`.
* `health/health.controller.spec.ts`: ready returns 503 when the database check fails.
* `D-auth/test/rateLimitBypass.test.js`: no key → never skip; production → never skip; short key rejected; correct header skips.

## Rollout and rollback
* Deploy order: set the new required environment variables → mark baseline applied on existing databases → deploy.
* Rollback: previous image still works with the same database, because the baseline makes no schema change.

## What was implemented

| Item | Change |
|---|---|
| Configuration | `backend/src/config/env.validation.ts` checks every setting at start-up; in production the API refuses to start with missing, short or placeholder secrets, or with `INTERNAL_TEST_KEY`, `PAYMENTS_MOCK_MODE=true` or `ALLOW_MOCK_AUTH=true`. The fallback Chapa key in `main.ts` is gone. |
| Payments | `payments/payment-mode.ts`: production is always live; the mock checkout and refund paths refuse to run in production. |
| Test shortcuts | One rule for every test shortcut (`D-auth/utils/rateLimitBypass.js`): no default key, off in production, 32+ characters, constant-time compare. Used by the rate limiters and the certificate pace check. Regression scripts read `INTERNAL_TEST_KEY` from the environment. |
| Social login | Mock OAuth profiles are impossible in production. |
| Webhooks | Google webhook fails closed in production; Zoom and Google compare tokens without throwing on length. |
| YouTube encryption | Missing secret or salt stops the API in production; development keeps the old defaults so existing data still decrypts. |
| Migrations | Baseline `0_init` generated from the schema and checked against a real PostgreSQL; `db push --accept-data-loss` removed; one-shot `migrate` step in Compose and a Kubernetes Job. See `docs/operations/DATABASE_MIGRATIONS.md`. |
| Queues and Redis | One notifications consumer; one Redis connection builder with password, user and TLS support for BullMQ and the cache. |
| Health | `/health/live` (process only) and `/health/ready` (database and Redis, 503 when either is down); `/health` kept as an alias. Kubernetes uses startup, liveness and readiness probes. |
| Containers | Node 22, `npm ci` from lock files, non-root user, image health check, separate `migrator` target. Compose binds databases to localhost and takes passwords from `.env`. Kubernetes Secret template with `REPLACE_ME` values, Redis password, restricted pod security context. |
| Repository | Removed committed `D-auth/.env`, `D-auth/node_modules`, `backend/dist`, the unused `D-auth/modles` copy and debug dumps. Lock files repaired. |
| Lint | Prettier applied in its own formatting-only commit. Real lint errors fixed (unused code, misused promises, regex escapes, empty catch blocks, a wrong import path in regression specs). Type-safety debt from `any` is reported as warnings (Q-07, phase 8). |
| CI | Node 22, `npm ci`, Prisma generate without a database, type check, format check, lint without `--fix`, unit tests, build; D-auth tests; a migrations job that applies all migrations to an empty PostgreSQL and fails on drift; web type check and build. |

### Actions for the owner after merging

1. **Rotate secrets.** `D-auth/.env` and `k8s/configmap-secrets.yaml` were public in git history. Generate new
   `JWT_SECRET`, database and SMTP passwords and any other value that was ever committed.
2. **Existing databases:** run the one-time baseline step in `docs/operations/DATABASE_MIGRATIONS.md` before deploying.
3. **Kubernetes:** create `ethiolearn-secrets` from `k8s/secrets.example.yaml` with real values (including
   `POSTGRES_PASSWORD` and `REDIS_PASSWORD`).
4. **Regression runs:** set the same 32+ character `INTERNAL_TEST_KEY` on a non-production server and on the runner.
