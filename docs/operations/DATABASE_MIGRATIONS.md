# Database migrations

The schema is managed with **Prisma Migrate**. `backend/prisma/schema.prisma` is the source of truth and every change
to it ships as a migration in `backend/prisma/migrations/`. The API never changes the schema when it starts.

`prisma db push` is no longer used anywhere: it can drop columns and tables without warning.

## Everyday development

```bash
cd backend
# 1. Edit prisma/schema.prisma
# 2. Create and apply a migration against your local database
npm run db:migrate:dev -- --name short_description
# 3. Commit schema.prisma and the new folder under prisma/migrations together
```

Review the generated `migration.sql` before committing. If it drops or renames a column that holds data, split the
change into steps (add new column, back-fill, switch reads, then drop in a later release).

CI applies every migration to an empty PostgreSQL and fails if `schema.prisma` differs from the migrations
(`npm run db:drift`).

## Releasing

Migrations run once per release, before the new API version starts:

- **Docker Compose:** the `migrate` service runs `prisma migrate deploy`; `backend` waits for it to finish.
- **Kubernetes:** run `k8s/migrate-job.yaml` (image built with `--target migrator`) and wait for it to complete,
  then roll out `backend-deployment`.

Write migrations so the previous API version keeps working while the new one rolls out (expand, then contract).

## Existing databases created with `db push` (one time)

Databases created before this change already have the tables but no migration history. Mark the baseline as applied
instead of running it, or Prisma will try to create tables that already exist:

```bash
cd backend
# 1. Back up first
pg_dump "$DATABASE_URL" --format=custom --file=before-baseline.dump
# 2. Check the live schema matches the baseline (should print "No difference detected")
npm run db:drift
# 3. Record the baseline as applied
npx prisma migrate resolve --applied 0_init
# 4. From now on
npm run db:migrate:deploy
```

If step 2 shows differences, the live database drifted from the schema. Fix that by hand (or with a reviewed
migration) before step 3; do not resolve the baseline over a mismatched database.

## Rollback

Prisma has no automatic down migrations. Roll back by restoring the backup taken before the release, or by shipping a
new forward migration that reverses the change. Keep destructive steps in their own release so a rollback never needs
data that was already dropped.
