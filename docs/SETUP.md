# Setting up Axumia Learnings on your computer

This is the path from a fresh clone to a running API, website and phone app, and to running the same checks CI runs. It takes about 20 minutes. For production, see [operations/DEPLOYMENT.md](operations/DEPLOYMENT.md).

## What you need

| Tool | Version | Used for |
|---|---|---|
| Node.js | 22 (the version CI uses) | API, D-auth, website |
| PostgreSQL | 16 | everything that stores data |
| Redis | 7 | queues, short-lived codes, rate limits |
| ffmpeg | any recent | turning uploaded videos into HLS (only if you upload videos) |
| Flutter | the version in `mobile/pubspec.yaml` | the phone app |
| Docker (optional) | 24 or newer | running everything with one command |

## The quick way: Docker Compose

```bash
docker compose up -d --build
docker compose ps
```

This starts Postgres, Redis, a one-off `migrate` job that applies the migrations, the API, the website and Nginx. Then:

- website: http://localhost
- API docs: http://localhost/api/docs
- health: http://localhost/health/ready

## Running each part yourself

### 1. Database and Redis

Create a database and note its connection string, for example `postgresql://postgres:password@localhost:5432/axumia`.

### 2. API (`backend/`)

```bash
cd backend
cp .env.example .env            # then set DATABASE_URL, JWT_SECRET and ENCRYPTION_KEY at least
npm ci
npx prisma migrate deploy       # apply every migration; never use db push
npx prisma generate
npm run start:dev               # http://localhost:3000, docs at /api/docs
```

`.env.example` explains every setting. With `NODE_ENV=development`, emails and texts are written to the log instead of being sent, and Chapa can run in mock mode (`PAYMENTS_MOCK_MODE=true`).

The first admin: register an account on the website, then in the database set `users.role = 'admin'` for it. Admins must set up two-step sign-in before the console opens.

### 3. D-auth (`D-auth/`)

The sign-in service is mounted by the API at `/auth`, so it needs no server of its own in development. Its settings are in `D-auth/.env.example`, and its tests run with `npm test` in that folder.

### 4. Website (`web/`)

```bash
cd web
npm ci
NEXT_PUBLIC_API_URL=http://localhost:3000 npm run dev -- -p 3001    # http://localhost:3001; the API has 3000
```

### 5. Phone app (`mobile/`)

```bash
cd mobile
flutter pub get
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:3000   # Android emulator; use your computer's LAN address on a real phone
```

After changing `lib/l10n/app_en.arb` or `app_am.arb`, run `python3 tool/gen_l10n.py`.

## The checks CI runs

Run them before you push. A red check blocks the merge.

```bash
# API
cd backend
npx prettier --check "src/**/*.ts" "test/**/*.ts"
npx tsc --noEmit -p tsconfig.json
npm run lint
npx jest
npm run openapi:write            # commit docs/api/openapi.json if it changed
npm run db:drift                 # against a database with every migration applied

# The 13 end-to-end gateway suites, against a throwaway database
export INTERNAL_TEST_KEY=<32+ characters> NODE_ENV=test
npm run build && PORT=3001 node dist/main.js &
npm run test:api:seed -- --url http://localhost:3001
npm run test:api -- --url http://localhost:3001

# Website
cd ../web
npx tsc --noEmit
npm run i18n:check
node scripts/check-colors.mjs
NEXT_PUBLIC_API_URL=http://localhost:4010 npm run build
npx playwright install chromium && npm run test:a11y     # axe, keyboard and security-header tests

# Phone app
cd ../mobile
python3 tool/gen_l10n.py --check
flutter analyze && flutter test
```

## Where to read next

- [ARCHITECTURE.md](ARCHITECTURE.md): how the parts fit together
- [operations/DATABASE_MIGRATIONS.md](operations/DATABASE_MIGRATIONS.md): making a schema change
- [operations/RUNBOOKS.md](operations/RUNBOOKS.md): what to do when something goes wrong
- [security/THREAT_MODEL.md](security/THREAT_MODEL.md) and [ACCESSIBILITY.md](ACCESSIBILITY.md)
- [privacy/DATA_MAP.md](privacy/DATA_MAP.md): what personal data is kept where
