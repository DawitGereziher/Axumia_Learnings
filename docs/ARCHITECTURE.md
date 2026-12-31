# Axumia Learnings — Architecture (as built)

> Written from a full read of the code on `main` at commit `aabefef` (2026-12-14).
> It describes what the code actually does today, not what older docs planned.
> Companion files: [GAP_ANALYSIS.md](GAP_ANALYSIS.md) and [ROADMAP.md](ROADMAP.md).

## 1. What the product is

A two-sided learning marketplace aimed at Ethiopia and East Africa, with four ways to learn and earn:

| Pillar | What happens | Main code |
|---|---|---|
| Self-paced courses | Instructor builds sections, lessons (mostly unlisted YouTube videos), PDFs and quizzes; students buy or enrol free, watch, track progress, earn a certificate | `backend/src/courses`, `content`, `quiz`, `certificates` |
| 1-on-1 tutoring | Instructor publishes availability slots; student books, pays, gets a Zoom/Meet link | `backend/src/bookings`, `session-monitoring` |
| Help requests | Student posts a problem with a budget; verified tutors bid; accepted bid becomes a paid help session with a confirm/dispute step | `backend/src/help-requests` |
| Community extras | Reviews with comments and reports, Q&A on lessons, resources library, wishlists, coupons, follows, XP/badges/leaderboard | `reviews`, `resources`, `gamification` |

Money moves through Chapa (Telebirr, CBE Birr, cards) in ETB. The platform keeps a commission (default 15 %) and instructors request payouts.

## 2. Repository layout

```
Axumia_Learnings/
├── backend/        NestJS 11 API (TypeScript), Prisma 7, PostgreSQL, BullMQ/Redis
│   ├── prisma/schema.prisma     ~1,000 lines, ~45 models, no migrations folder
│   ├── src/<module>/            one folder per feature module (see §4)
│   ├── test/regression/         black-box API scripts (.mjs) + a few jest specs
│   └── dist/                    compiled output, committed by mistake
├── D-auth/         Plain Express auth library (JS), mounted into the API at /auth
├── web/            Next.js 16 App Router, React 19, Tailwind 4 (37 pages, all client components)
├── mobile/         Flutter app (Provider state, http, secure storage, YouTube player)
├── k8s/            Namespace, configmap/secret, backend, web, postgres, redis, ingress
├── docker-compose.yml, nginx.conf, .github/workflows/ci.yml
└── *.md            Older design docs (README, PROJECT_ANALYSIS, V1_RELEASE_SPECIFICATION, architecture-design)
```

Size of hand-written code (excluding lock files, `dist`, platform folders): about 45k lines.
Backend ~16k, web ~24k, mobile ~9k, D-auth ~2k.

## 3. Runtime topology

```
Browser (Next.js) ─┐                       ┌─ PostgreSQL 15 (single DB, shared by D-auth and Prisma)
Flutter app ───────┼─> Nginx ─ /api, /auth ─> NestJS process ─┼─ Redis 7 (BullMQ queues, cache)
                   │         └─ /  ──────────> Next.js server  ├─ Cloudflare R2 (public + private buckets)
                   │                                           ├─ Chapa (checkout, verify, refund, webhook)
                   │                                           ├─ YouTube (unlisted lesson videos)
                   │                                           ├─ Zoom / Google OAuth + webhooks (session monitoring)
                   │                                           └─ SMTP (Nodemailer), SMS (AfroMessage, stubbed)
```

* One NestJS process serves the REST API under `/api`, D-auth under `/auth`, and `/health`.
  The same process also runs the BullMQ workers (no separate worker deployment).
* D-auth is not a separate service at runtime. `backend/src/main.ts` imports it with a relative path
  (`../../D-auth`) and mounts its Express router. It opens its own `pg` pool (max 5) next to Prisma's.
* Swagger is served at `/api/docs` outside production.

## 4. Backend modules

| Module | Responsibility | Notes |
|---|---|---|
| `prisma` | `PrismaService` using the `pg` driver adapter | Schema applied with `prisma db push`, no migration history |
| `common` | Guards (`DAuthGuard`, `RolesGuard`, `AdminGuard`, `ReferrerGuard`, throttler), `AllExceptionsFilter`, cache, rate-limit and access-log services, string enums | Guards call D-auth's `verifyToken` directly |
| `users` | Profile, instructor profile + KYC application, public instructor pages, follows | KYC sets `submitted`; admin approves |
| `admin` | Users, KYC queue, course moderation, transactions (+CSV), categories, payouts, stats, queue status | Whole controller behind `AdminGuard` |
| `courses` | Catalogue + search, course/section/lesson/material CRUD, enrolment (free and paid), progress heartbeats, wishlist, coupons (validate only), lesson Q&A, instructor analytics | `courses.service`, `lessons.service`, `enrollment.service`, `qa.service` |
| `content` | Encrypts YouTube IDs (AES with scrypt key), signs short-lived content tokens, referrer checks, access logs | Deterrence against casual sharing; not DRM |
| `quiz` | Quiz + question CRUD (owner-checked), attempts, grading, attempt limits | Grading and timing run on the server only at submit time |
| `certificates` | Completion checks, PDF via pdfkit, public verify by number | Number = timestamp + 4 random digits |
| `bookings` | Slots, booking request inside a DB transaction (capacity check), confirm/complete/cancel, reminders queued | Payment moves booking `awaiting_payment → pending` |
| `help-requests` | Requests, bids, accept → session, helper complete, student confirm/dispute, admin force-complete | |
| `payments` | Chapa checkout for course/booking/help session, webhook, client-side verify, refunds, abandoned cleanup, earnings, payout requests | `transactions` row per payment; statuses are mutable |
| `reviews` | Course reviews (validation rules), helpful votes, reports, threaded comments, instructor responses, session reviews | |
| `gamification` | XP table, levels, badges, streaks; the server awards XP and `POST /award` re-checks the DB | |
| `leaderboard` | Learner and instructor boards by period and course, privacy choices, admin exclusions (docs/LEADERBOARD.md) | Computed in SQL from existing records, cached 60 s |
| `mastery` | Skills map, tagging, question banks, learning event stream, mastery (knowledge tracing + recall half-life), daily review, adaptive practice, placement tests (docs/MASTERY.md) | Pure model in `mastery-model.ts`; quizzes and finished lessons feed it |
| `reach` | Data saver settings, Telegram bot and mini app sign-in, SMS reminders and replies, daily review reminders (docs/REACH.md) | Telegram and SMS switch off when their settings are empty |
| `exams` | Grade 12 mock exam blueprints, server-timed sittings drawn from question banks, score prediction, study plans, results for organisations (docs/EXAMS.md) | Pure model in `exam-model.ts`; answers feed mastery |
| `cohorts` | Cohorts with weekly plans, live classes with attendance, study groups (under-18s grouped apart), private group boards, peer-reviewed assignments, group challenges (docs/COHORTS.md) | Rules in `cohort-rules.ts` |
| `credentials` | Open Badges 3.0 skill and exam badges, public skills profiles, supervised mock exam windows, job board with consented applications (docs/CREDENTIALS.md) | Signs with the certificates key |
| `enterprise` | Organisation single sign-on (OpenID Connect), SCIM 2.0 user provisioning, seat invoices with VAT, the managers' dashboard (docs/ENTERPRISE.md) | Uses organisations and the session bridge |
| `insights` | Feature switches and A/B experiments, daily platform totals, recommendations, reminders for stopped courses and the managers' Monday note (docs/INSIGHTS.md) | Daily job on the `insights` queue |
| `tutor` | AI tutor grounded in course text, instructor co-pilot (questions, summaries, Amharic captions, grading suggestions), guardrails, daily limits, usage report (docs/AI_TUTOR.md) | Mock provider by default; a live provider needs AI_DATA_TRANSFER_APPROVED |
| `resources` | Study resource library with MIME allow-list | |
| `storage` | Presigned PUT URLs and direct upload (50 MB) to R2; signed GET for private files | |
| `session-monitoring` | Instructor Zoom/Google OAuth (tokens AES-GCM encrypted), meeting creation, webhooks that record start/end events and flag short sessions | |
| `notifications` + `queue` | BullMQ queues `notifications`, `payouts`, `transcoding`; email via Nodemailer | Two processors are registered on the same `notifications` queue |
| `transcoding` | Worker stub (logs only) | |
| `health` | DB + Redis check at `/health` | |

Cross-cutting: global `ValidationPipe` (whitelist + forbid unknown), Helmet, compression, CORS to `FRONTEND_URL`,
`@nestjs/throttler` (10/s, 30/10 s, 100/min) plus `express-rate-limit` on `/auth/*` and `/api/payments`.

## 5. Identity and access (D-auth)

* Email + password (bcrypt); Google, Facebook, Microsoft and Apple sign-in wired in `main.ts`, each switched on by its settings (`docs/SIGN_IN_SETUP.md`); `GET /auth/providers` lists which are on.
* Access token: HS256 JWT, 15 minutes, claims `id, email, name, role, isEmailVerified`, issuer `d-auth`. Shared secret `JWT_SECRET`.
* Refresh token: 64 random bytes, stored as plain text in `refresh_tokens`, 30 days, rotated on every refresh.
* OAuth success: tokens parked in an in-memory `Map` under a one-time code (30 s) and exchanged by the browser at `/auth/oauth/exchange`.
* Roles: `student`, `instructor` (self-selected at sign-up), `admin`. Instructors can teach only after KYC approval.
* Web stores both tokens in `localStorage` and sends `Authorization: Bearer`. Mobile uses `flutter_secure_storage`.
* D-auth creates its own tables at start-up with `CREATE TABLE IF NOT EXISTS`; Prisma also maps them.

## 6. Data model (main entities)

```
User 1─1 InstructorProfile 1─* Course 1─* CourseSection 1─* CourseLesson 1─* LessonMaterial
                                │                           └─1 Quiz 1─* QuizQuestion
                                ├─* AvailabilitySlot 1─* Booking ─1 Transaction ─1 Payout
                                ├─* HelpBid ─ HelpSession ─1 Transaction
                                └─* InstructorVideoAccount, SessionEvent
User 1─* CoursePurchase 1─* LessonProgress        User 1─* QuizAttempt 1─* QuizAnswer
User 1─* CourseReview 1─* ReviewComment / ReviewHelpfulVote / ReviewReport / InstructorResponse
User 1─* Certificate, Wishlist, LessonQuestion, InstructorFollow, UserStats, XPLog, UserBadge
Standalone: Category, Coupon, Resource, RateLimitRecord, ContentAccessLog
```

* Money columns are `Decimal(10,2)`; currency is a free string defaulting to `ETB`.
* Statuses are free-text strings (e.g. `pending | awaiting_payment | paid | abandoned | refunded`), only partly mirrored in `common/enums`.
* `Transaction` links to exactly one of booking, purchase or help session (three nullable unique FKs) and keeps `platform_fee`.

## 7. Key flows

**Course purchase.** `POST /api/payments/courses/:id/checkout` → pending `Transaction` (fee computed) → Chapa checkout URL →
student pays → Chapa calls `POST /api/payments/webhook/chapa` (HMAC check) and/or the browser polls `GET /api/payments/verify/:ref` →
server re-verifies with Chapa, checks amount, flips the row to `paid` with a conditional update, creates `CoursePurchase`, queues email.
In "mock mode" (no real Chapa key) the purchase is fulfilled immediately without payment.

**Learning.** Lesson page asks for a signed content token → decrypted YouTube ID → protected player → heartbeats
`POST /api/courses/lessons/:id/progress` update `LessonProgress` and `CoursePurchase.completion_pct` → quiz attempts →
`POST /api/certificates/courses/:id` generates a PDF once completion rules pass.

**Tutoring.** Instructor creates slots (KYC-gated) → student requests a booking (transactional capacity increment) →
checkout as above → booking `pending` → instructor confirms and adds a meeting link (or creates one through the Zoom/Google
integration) → webhooks record session start/end → instructor marks complete → earnings become available.

**Help requests.** Student posts → tutors bid → student accepts a bid → help session `awaiting_payment` → paid → `scheduled` →
helper marks complete → student confirms (or disputes) → admin can force-complete.

**Payouts.** Earnings are recomputed on every request from purchases and paid bookings, minus the current commission and
existing payouts → instructor requests a payout → admin approves → `payouts` queue job marks it paid.

## 8. Clients

* **Web** (`web/`): every page is a client component (`'use client'`), data fetched in the browser through `lib/api.ts`
  (refresh mutex on 401). Design system in `globals.css`. Translations in `lib/translations.ts` for 8 languages; only
  English and Amharic are fairly complete and about a third of pages use them. Root `<html lang="am">` is fixed.
* **Mobile** (`mobile/`): Flutter with Provider; screens for explore, course detail, lesson player, quiz, wishlist,
  sessions, help marketplace, earnings, payments (Chapa in a WebView). API base URL is hard-coded to localhost.

## 9. Build, test and deploy

* `docker-compose.yml`: postgres, redis, backend, web, nginx. Backend container runs `prisma db push --accept-data-loss` on every start.
* `k8s/`: single-replica Postgres and Redis StatefulSets inside the cluster, backend/web Deployments, ingress.
* CI (`.github/workflows/ci.yml`): backend `npm ci`, type check, lint (`--fix`), build, unit tests; web type check and build.
  No D-auth, mobile, regression or security jobs. No deploy job.
* Tests: 2 jest unit specs in `src/`, 6 jest specs and 13 `.mjs` scripts in `test/regression` that need a running server and database.

## 10. How to run locally (today)

```bash
docker compose up --build          # http://localhost (nginx) — uses dev passwords baked into the compose file
# or, by hand:
cd backend && npm install && npx prisma generate && npx prisma db push && npm run start:dev   # :3000
cd web && npm install && npm run dev                                                           # :3001
cd mobile && flutter pub get && flutter run
```

Required backend settings: `DATABASE_URL`, `JWT_SECRET`, `REDIS_HOST`, `CHAPA_SECRET_KEY`, `CHAPA_WEBHOOK_SECRET`,
plus R2, SMTP, OAuth, `ENCRYPTION_KEY`, `CONTENT_SIGNATURE_SECRET`, `YOUTUBE_ENCRYPTION_SECRET/SALT`. See `backend/.env.example`.
