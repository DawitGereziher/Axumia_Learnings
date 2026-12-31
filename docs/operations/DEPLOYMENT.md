# Deploying and running Axumia Learnings

How the platform runs in production on Kubernetes, how a release goes out, and how to get the data back.
Manifests: `k8s/`. Images: `backend/Dockerfile` (API, worker and migration) and `web/Dockerfile`.

## What runs

| Workload | Manifest | Replicas | Role |
|---|---|---|---|
| `web-deployment` | `web.yaml` | 2–6 (HPA) | Next.js web app |
| `backend-deployment` | `backend.yaml` | 2–8 (HPA) | API and D-auth, `APP_ROLE=api` |
| `backend-worker` | `worker.yaml` | 1–4 (HPA) | Background jobs, `APP_ROLE=worker` |
| `backend-migrate` | `migrate-job.yaml` | Job, once per release | `prisma migrate deploy` |
| `postgres-backup` | `backup-cronjob.yaml` | CronJob, nightly | `pg_dump` to object storage |
| Postgres, Redis | `postgres.yaml`, `redis.yaml` | 1 | **Development and staging only** |

`APP_ROLE` decides what a backend process does. `all` (the default, used by docker-compose and local development)
answers HTTP and runs the queue workers. `api` answers HTTP only: its workers exist but never pick up a job. `worker`
runs the jobs (emails, finance releases and reconciliation, payouts, booking auto-complete, help-session
auto-confirm, xAPI and LTI score forwarding, privacy requests, retention). It still listens on port 3000 for its
probes, but no Service or ingress points at it. `GET /health/ready` reports the role.

Splitting them means a burst of emails or a large data export never slows page loads, and each side scales on its
own CPU.

### Hosts (`ingress.yaml`)

| Host | Serves | Setting |
|---|---|---|
| `learn.example.com` | the web app, plus `/api` and `/auth` on the same origin so sessions stay in host-only cookies | `FRONTEND_URL`, `NEXT_PUBLIC_API_URL` |
| `api.example.com` | the whole API: mobile app, partners, LTI launch and key set, sign-in callbacks | `API_PUBLIC_URL` |
| `content.example.com` | uploaded course packages (`/content` only), on their own site | `CONTENT_ORIGIN` |

TLS certificates come from cert-manager (`cert-manager.io/cluster-issuer: letsencrypt`); HTTP redirects to HTTPS,
and ingress-nginx sends HSTS on TLS hosts. Replace the `example.com` hosts in `ingress.yaml` and
`configmap-secrets.yaml`; the API refuses to start in production while `FRONTEND_URL`, `API_PUBLIC_URL` or `CONTENT_ORIGIN` still points at a sample host (`example.com`, `.local`, `localhost`).
`NEXT_PUBLIC_API_URL` is compiled into the web image, so build it with `--build-arg NEXT_PUBLIC_API_URL=...`.

### Resilience

- **Probes:** startup and liveness on `/health/live` (never touches the database, so a slow database doesn't get
  healthy pods restarted), readiness on `/health/ready` (database and Redis).
- **Shutdown:** a `preStop` pause lets the load balancer stop sending traffic before the process exits; Nest then
  closes HTTP connections and the queue workers. Workers get 90 seconds to finish the job they're on.
- **Autoscaling and disruption budgets** (`autoscaling.yaml`): scale on CPU; at least one API and one web pod stay up
  while nodes are drained or upgraded. Needs metrics-server.
- **Network rules** (`network-policy.yaml`): everything inbound is denied unless listed. The ingress controller
  reaches web and API, the web reaches the API, Prometheus reaches `/metrics`, and only the API, workers, migration
  and backup jobs reach Postgres; only the API and workers reach Redis. Outbound stays open (Chapa, email, R2,
  Google, Zoom, partner LMSs). Needs a network plugin that enforces NetworkPolicy.
- **Pod security:** non-root users, read-only root file systems (writable `/tmp` and Next.js cache volumes), no
  privilege escalation, all Linux capabilities dropped, the runtime's default seccomp profile.

## A release

CI (`.github/workflows/ci.yml`) builds the three images, scans them for critical vulnerabilities that have a fix,
and checks the manifests with kubeconform on every pull request. To release a commit that passed:

1. Build and push the images with the commit as the tag (`axumia-backend:<sha>`, `axumia-backend-migrate:<sha>`,
   `axumia-web:<sha>`), and set that tag in `backend.yaml`, `worker.yaml`, `migrate-job.yaml` and `web.yaml`.
   Never deploy `:latest`.
2. Run the migration and wait for it:
   ```bash
   kubectl -n ethiolearn delete job backend-migrate --ignore-not-found
   kubectl -n ethiolearn apply -f k8s/migrate-job.yaml
   kubectl -n ethiolearn wait --for=condition=complete job/backend-migrate --timeout=5m
   ```
   Migrations must work with both the old and the new code (add first, remove in a later release), because old pods
   keep serving during the rollout. See `docs/operations/DATABASE_MIGRATIONS.md`.
3. Roll out: `kubectl apply -f k8s/backend.yaml -f k8s/worker.yaml -f k8s/web.yaml`, then
   `kubectl -n ethiolearn rollout status deploy/backend-deployment` (and the other two).
4. Watch the alerts and error tracking for 15 minutes (`docs/operations/OBSERVABILITY.md`).
5. Roll back if needed: `kubectl -n ethiolearn rollout undo deploy/backend-deployment` (and the others). A migration
   isn't rolled back; that's why migrations stay compatible with the previous release.

First install, in this order: `namespace.yaml`, the Secret (from `secrets.example.yaml`, through your secret manager),
`configmap-secrets.yaml`, `network-policy.yaml`, the database (managed, or `postgres.yaml` and `redis.yaml` for
staging), `migrate-job.yaml`, `backend.yaml`, `worker.yaml`, `web.yaml`, `autoscaling.yaml`, `ingress.yaml`,
`backup-cronjob.yaml`, and `monitoring.yaml` where the Prometheus Operator runs.

## Database: production setup, backups and restore

**Use a managed Postgres for production** (for example AWS RDS or Aurora, Google Cloud SQL, Azure Database for
PostgreSQL, DigitalOcean or Neon) with:

- a standby in a second zone (automatic failover);
- point-in-time recovery for at least 14 days;
- encryption at rest, TLS required (`?sslmode=require` in `DATABASE_URL`);
- the same major version in every environment and in CI (CI uses 16).

Likewise use a managed Redis with a password and TLS. Redis holds queues and short-lived codes, so losing it delays
jobs but loses no records.

Targets: lose at most **5 minutes** of data (RPO) and be back within **1 hour** (RTO).

**Backups.** The provider's point-in-time recovery is the main backup. `backup-cronjob.yaml` adds a nightly off-site
copy in Postgres's custom format, uploaded to a separate bucket (keep it with versioning or object lock and a 35-day
lifecycle rule). For the in-cluster database in staging, it is the only backup.

**Restore drill, every quarter** (and after any change to the database setup):

1. Restore to a new, separate database: the provider's point-in-time restore, or from a dump:
   ```bash
   aws s3 cp s3://$BACKUP_S3_BUCKET/postgres/axumia-<time>.dump . --endpoint-url $BACKUP_S3_ENDPOINT
   createdb axumia_restore
   pg_restore --no-owner --no-privileges --dbname=axumia_restore axumia-<time>.dump
   ```
2. Point a staging API at it and run `npx prisma migrate status`: it should report no pending migrations.
3. Check that the latest rows are there: newest `transactions.created_at`, `users` count, ledger totals
   (`GET /api/admin/finance/reconciliation`).
4. Write down how long it took and how old the newest row was. Those are your real RTO and RPO.
5. Delete the restored database.

**Keys.** Backups contain encrypted fields (KYC, payout accounts, OAuth tokens). Without `ENCRYPTION_KEY` they can't
be read, so keep that key in the secret manager with its own backup, separate from the database backups.

## Needs you

- The hosting provider for Kubernetes, the managed Postgres and Redis, and the real domain names.
- A container registry, and who may push to it.
- A bucket and key for backups, and someone to run the quarterly restore drill.
