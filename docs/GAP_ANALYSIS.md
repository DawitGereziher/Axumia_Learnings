# Axumia Learnings — Gap Analysis against international platforms and standards

> Based on the code at commit `aabefef` (2026-12-14). Each finding names the file it comes from, so it can be checked.
> Severity: **Critical** = money, data or accounts can be lost or abused in production; **High** = blocks an
> international-grade launch; **Medium** = expected by users or auditors, workable short term; **Low** = polish.
> The phase column points to [ROADMAP.md](ROADMAP.md).

## 1. Summary

The product surface is broad and ahead of many early-stage platforms: courses, quizzes, certificates, 1-on-1 tutoring,
a help-request marketplace, reviews, gamification, KYC, Chapa payments and a Flutter app all exist. The gaps are mostly
**underneath** the features: production safety switches that fail open, a mutable payments table instead of a ledger,
secrets in git, no database migrations, browser token storage, very thin automated testing, and little of the
interoperability, accessibility and privacy work that international buyers and regulators expect.

| Area | Today | Target | Biggest gaps |
|---|---|---|---|
| Release safety & config | Weak | Strong | Mock payments can switch on in production, schema `db push --accept-data-loss` on boot, secrets committed, CI broken |
| Security (OWASP ASVS 5.0 L2) | Partial | L2 | Tokens in `localStorage`, plain refresh tokens, fixed rate-limit bypass key, unguarded routes, guessable certificate numbers |
| Payments & ledger | Partial | Strong | No double-entry ledger, payout race, refunds don't revoke access, coupons not applied, help-session auto-confirm missing |
| Learning & assessment | Good features, weak integrity | Strong | Quiz timer not enforced, substring grading, attempt-limit race, certificates not verifiable credentials |
| Interoperability (LTI/xAPI/SCORM/QTI/Open Badges) | None | Core set | No standards support at all |
| Accessibility (WCAG 2.2 AA) | Unknown, likely failing | AA | No audit, few ARIA attributes, no captions/transcripts policy, colour/focus unverified |
| i18n / l10n | Partial | Full | ~1/3 of pages translated, 6 of 8 languages stubbed, no RTL, fixed `lang="am"`, mobile not localised |
| Privacy (GDPR, Ethiopia PDP Proclamation 1321/2024) | Minimal | Compliant | No export/delete, no consent records, KYC/tax/payout data stored in plain text, no retention policy |
| Quality & testing | Thin | Gated | 2 unit specs; regression suite not in CI; no e2e, coverage or contract tests |
| Observability & operations | Minimal | Production | Console logs, no tracing/metrics/alerts, no backups, single-replica in-cluster DB, workers share the API process |
| Scalability & performance | Single node | Horizontal | In-memory OAuth codes, all web pages client-rendered, video transcoding stub |

## 2. How we compare with established platforms

| Capability | Moodle | Canvas | Open edX | Coursera / Udemy | Axumia today |
|---|---|---|---|---|---|
| Course authoring (sections, lessons, files) | ✅ | ✅ | ✅ | ✅ | ✅ |
| Quizzes with question banks, randomisation, timers | ✅ | ✅ | ✅ | ✅ | ⚠️ basic, timer not enforced |
| Gradebook / grade export | ✅ | ✅ | ✅ | ✅ | ❌ |
| Certificates verifiable by third parties (Open Badges / VC) | ✅ plugin | ✅ | ✅ | ✅ | ⚠️ lookup page only |
| LTI 1.3 Advantage | ✅ | ✅ | ✅ | ⚠️ | ❌ |
| xAPI / cmi5 / SCORM import | ✅ | ⚠️ | ⚠️ | ❌ | ❌ |
| QTI import/export | ✅ | ✅ | ✅ | ❌ | ❌ |
| Discussion forums / cohorts | ✅ | ✅ | ✅ | ✅ | ⚠️ lesson Q&A only |
| Live sessions | ✅ plugin | ✅ | ⚠️ | ⚠️ | ✅ booking + Zoom/Meet |
| Marketplace with instructor payouts | ❌ | ❌ | ❌ | ✅ | ✅ (needs ledger) |
| Accessibility conformance report (VPAT / WCAG 2.x AA) | ✅ | ✅ | ✅ | ✅ | ❌ |
| Full localisation incl. RTL | ✅ 100+ langs | ✅ | ✅ | ✅ | ⚠️ |
| Data export / account deletion | ✅ | ✅ | ✅ | ✅ | ❌ |
| Mobile app with offline download | ✅ | ✅ | ✅ | ✅ | ⚠️ no offline |
| MFA, SSO (SAML/OIDC) for organisations | ✅ | ✅ | ✅ | ✅ | ⚠️ social login only |
| Organisations / B2B tenants | ✅ | ✅ | ✅ | ✅ (for Business) | ❌ |
| Local payments (Telebirr, CBE Birr) | ❌ | ❌ | ❌ | ❌ | ✅ — a real advantage |
| Low-bandwidth delivery | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ✅ via YouTube; no offline |

## 3. Detailed findings

### 3.1 Release safety, configuration and supply chain

| ID | Finding | Evidence | Standard | Severity | Phase |
|---|---|---|---|---|---|
| R-01 | In production, a missing or placeholder Chapa key puts payments into **mock mode**, which grants courses, bookings and help sessions without payment. `main.ts` also injects a fallback key and webhook secret instead of refusing to start. | `payments.service.ts` `isMockMode()`; `main.ts` lines 22-30 | ASVS V13 (configuration), fail-secure | Critical | 1 |
| R-02 | Backend container runs `prisma db push --accept-data-loss` on every start. A schema change can silently drop columns or tables with live data. There is no `prisma/migrations` history. | `docker-compose.yml`; `backend/prisma/` | Change management (ISO 27001 A.8.32) | Critical | 1 |
| R-03 | Secrets committed to git: `D-auth/.env` (includes a real-looking `JWT_SECRET`), dev passwords in `docker-compose.yml`, an R2 public bucket host in `next.config.ts` and mobile constants. The JWT secret must be treated as leaked and rotated. | `D-auth/.env` tracked despite `.gitignore` | ASVS V13.3, CWE-798 | Critical | 1 |
| R-04 | Rate limits can be bypassed by anyone with the header `x-internal-test-key`; the default value is hard-coded in public source. | `main.ts`, `D-auth/core/AuthManager.js` | ASVS V2.2 (anti-automation) | Critical | 1 |
| R-05 | Fallback secrets used when env vars are missing: YouTube ID encryption secret/salt, D-auth JWT secret in non-prod, content signature secret outside prod. | `content/youtube.service.ts`, `D-auth/utils/jwt.js` | ASVS V13.3 | High | 1 |
| R-06 | CI is red: `backend/package-lock.json` is out of sync with `package.json`, so `npm ci` fails. Lint runs with `--fix` in CI (should only check). D-auth, mobile and regression tests are not in CI. | `.github/workflows/ci.yml` | SLSA L1-2, CI hygiene | High | 1 |
| R-07 | Compiled `backend/dist/` and stray debug files (`*_errors.txt`, `dump_logs.js`, `tmp/`, `prisma.config.ts.bak`) are committed. | repo tree | Repo hygiene | Medium | 1 |
| R-08 | No central, validated configuration schema; each service reads `process.env` with its own defaults. | many services | 12-factor III | High | 1 |
| R-09 | No dependency, secret or container scanning; no SBOM; base images unpinned. | CI, Dockerfiles | OWASP Top 10 A06, SLSA | Medium | 8 |
| R-10 | Social login can be faked: with `ALLOW_MOCK_AUTH=true`, the Google, Microsoft, Apple and Facebook plugins sign users in with a made-up profile, and nothing stops this in production. | `D-auth/plugins/*Plugin.js` | ASVS V6 (authentication) | Critical | 1 |
| R-11 | The Google Calendar webhook accepts every call when `GOOGLE_WEBHOOK_CHANNEL_TOKEN` is unset, and the Zoom check throws a 500 instead of a 401 on a short signature. | `session-monitoring/webhooks/webhook.guard.ts` | ASVS V13 (fail-secure) | High | 1 |
| R-12 | Anyone can skip the course pace check and get a certificate early by sending the public regression key in `x-internal-test-key`. | `certificates/certificates.controller.ts` | ASVS V8 (business logic) | High | 1 |
| R-13 | `D-auth/node_modules` (1,140 files) is committed; `npm ci` fails in backend and web because the lock files are out of date; lint reports 1,785 problems, so CI cannot pass. | repo tree, `ci.yml` | SLSA L1, CI hygiene | High | 1 |
| R-14 | `prisma generate` fails without `DATABASE_URL`, so type checks and builds need a database setting even when none is used. | `backend/prisma.config.ts` | Build hygiene | Low | 1 |

### 3.2 Identity, sessions and access control

| ID | Finding | Evidence | Standard | Severity | Phase |
|---|---|---|---|---|---|
| A-01 | Web keeps access and refresh tokens in `localStorage`; any XSS steals a 30-day session. No Content-Security-Policy on the web app. | `web/src/lib/auth.ts`, `next.config.ts` | ASVS V3 (session management), OWASP Top 10 A07 | High | 2 |
| A-02 | Refresh tokens stored in plain text; reuse of a rotated token is not detected as theft (should revoke the whole token family). | `D-auth/adapters/PgAdapter.js`, `AuthManager.js /refresh` | RFC 9700 (OAuth 2.0 Security BCP) | High | 2 |
| A-03 | Role and email-verified status live in the JWT for 15 min; demotion, ban or role change don't take effect until expiry. No ban/disable check in `DAuthGuard`. | `common/guards/d-auth.guard.ts` | ASVS V8 | Medium | 2 |
| A-04 | OAuth one-time codes kept in an in-process `Map`; breaks with more than one replica and is lost on restart. | `AuthManager.js` | Scalability | High | 2 |
| A-05 | No MFA for admins or instructors who handle money; no account lockout beyond IP rate limits; password rule is length ≥ 8 only, no breached-password check. | `AuthManager.js` | NIST SP 800-63B, ASVS V2 | High | 2 |
| A-06 | Several review routes (`PUT/DELETE /reviews/:id`, helpful votes, reports, comments) have **no guard** and read `req.user.id`, so anonymous calls crash with 500 instead of 401. | `reviews/reviews.controller.ts` | ASVS V8.1 | High | 2 |
| A-07 | Email verification is not required for buying, teaching or posting. | guards | ASVS V2 | Medium | 2 |
| A-08 | Two token-verification paths (`DAuthGuard` and `AdminGuard` each re-implement parsing); `x-auth-token` header accepted as an alternative. | guards | Defence in depth | Low | 2 |
| A-09 | No audit log of privileged actions (KYC decisions, refunds, payout approvals, role changes). | `admin/` | ASVS V7, SOC 2 CC7 | High | 2 |
| A-10 | No organisation SSO (SAML 2.0 / OIDC) or SCIM for B2B customers. | — | Enterprise readiness | Low | 10 |
| A-11 | A single help request returns every bid (amounts and helpers) to any signed-in caller; the requester id is passed but never used. | `help-requests.service.ts` `getRequest` | ASVS V8 (access control) | High | 2 |

> **Status:** A-01 … A-09 and A-11 are addressed on branch `phase-2/identity-access`; see [phases/PHASE_2.md](phases/PHASE_2.md#what-was-implemented).

### 3.3 Payments, ledger and marketplace integrity

| ID | Finding | Evidence | Standard | Severity | Phase |
|---|---|---|---|---|---|
| P-01 | `transactions` is a mutable status table, not an append-only double-entry ledger. Balances are recomputed from purchases and bookings, which cannot be audited or reconciled. | `schema.prisma`, `getInstructorEarnings` | Double-entry accounting, SOX-style controls | Critical | 3 |
| P-02 | Payout requests race: two parallel requests both pass the balance check. No row lock or ledger hold. | `requestInstructorPayout` | Concurrency control | Critical | 3 |
| P-03 | Earnings use today's commission percent, not the `platform_fee` stored at sale; refunded purchases and free enrolments still count as earnings; help-session earnings are not counted at all. | `getInstructorEarnings` | Revenue recognition | High | 3 |
| P-04 | Refund marks the whole transaction `refunded` even for partial refunds and does **not** remove course access. | `refundTransaction` | Correctness | High | 3 |
| P-05 | Coupons are validated but never applied at checkout; usage counts never increase. | `enrollment.service.ts`, `payments.service.ts` | Correctness | Medium | 3 |
| P-06 | Help sessions promise auto-confirm after 24 h, but no job does it; money can stay stuck in `helper_completed`. | `help-requests.service.ts` | Marketplace SLA | High | 3 |
| P-07 | Webhook signature accepts a second form (HMAC of the secret itself), a constant value that can be replayed forever. Currency is not checked on verify. Mitigated today because the server re-verifies with Chapa. | `chapa.service.ts` | ASVS V10 / webhook security | Medium | 3 |
| P-08 | No daily reconciliation against Chapa, no payout hold/dispute window enforced, no idempotency key on checkout. | payments module | PCI DSS mindset, ops | High | 3 |
| P-09 | Payout destination (`account_details`) stored in plain text and can be changed per request without re-authentication. | `Payout` model | Fraud controls, ASVS V6 | High | 3 / 7 |
| P-10 | Tax: no VAT/withholding handling, no invoices or receipts with sequential numbers. | — | Ethiopian tax rules, international invoicing | Medium | 3 |

> **Status:** P-01 … P-10 and Q-05 are addressed on branch `phase-3/money-integrity`; see [phases/PHASE_3.md](phases/PHASE_3.md#8-what-was-implemented).

### 3.4 Learning, assessment and credentials

| ID | Finding | Evidence | Standard | Severity | Phase |
|---|---|---|---|---|---|
| L-01 | Quiz time limit is stored but not enforced on the server (no attempt start time). | `quiz.service.ts` | Assessment integrity | High | 4 |
| L-02 | Short-answer grading uses `includes`, so an answer containing many words can match. | `quiz.service.ts isCorrect` | Assessment integrity | High | 4 |
| L-03 | Max-attempts check is count-then-insert, so parallel submits exceed the limit. | `quiz.service.ts` | Concurrency | Medium | 4 |
| L-04 | Certificate numbers are `AXM-<timestamp>-<4 digits>`: guessable and enumerable; certificates are not signed or exportable as Open Badges 3.0 / W3C Verifiable Credentials. | `certificates.service.ts` | Open Badges 3.0, W3C VC 2.0 | High | 4 |
| L-05 | No question banks, randomisation, partial credit, manual grading, rubrics or gradebook. | quiz module | Parity with Moodle/Canvas | Medium | 4 / 10 |
| L-06 | Course versioning fields exist but enrolled learners are not pinned to a version; editing a published course changes it under students. | `Course.version` | Content governance | Medium | 4 |
| L-07 | Progress completes on heartbeats sent by the client; there is no server-side plausibility check for watch time beyond counters. | `lessons.service.ts` | Integrity | Medium | 4 |
| L-08 | Video transcoding worker is a stub; all paid video relies on unlisted YouTube, which cannot stop sharing of the video ID once decrypted in the browser. | `transcoding.processor.ts` | Content protection | Medium | 9 |

> **Status:** L-01 … L-04, L-06 and L-07, and the question pool and review part of L-05, are addressed on branch `phase-4/learning-integrity`; see [phases/PHASE_4.md](phases/PHASE_4.md#8-what-was-implemented).

### 3.5 Interoperability (e-learning standards)

| ID | Finding | Standard | Severity | Phase |
|---|---|---|---|---|
| I-01 | No LTI 1.3 / LTI Advantage (as a tool, to plug Axumia courses into university LMSs; or as a platform, to launch external tools). | 1EdTech LTI 1.3, Deep Linking 2.0, AGS, NRPS | High | 5 |
| I-02 | No xAPI statements or Learning Record Store export. | xAPI 2.0 (IEEE 9274.1.1) | Medium | 5 |
| I-03 | No SCORM 1.2/2004 or cmi5 package import. | ADL SCORM, cmi5 | Medium | 5 |
| I-04 | No QTI import/export of question banks. | 1EdTech QTI 3.0 | Low | 5 |
| I-05 | No public, versioned API contract for partners (OpenAPI exists only in dev). | OpenAPI 3.1 | Medium | 5 |

> **Status:** I-01 … I-05 are addressed on branch `phase-5/interoperability`; see [phases/PHASE_5.md](phases/PHASE_5.md#8-what-was-implemented).

### 3.6 Accessibility

| ID | Finding | Standard | Severity | Phase |
|---|---|---|---|---|
| X-01 | No accessibility audit or automated checks; only ~36 ARIA attributes across 37 pages; custom player and quiz components have unknown keyboard and screen-reader support. | WCAG 2.2 AA (2.1.1, 2.4.7, 2.4.11, 4.1.2) | High | 6 |
| X-02 | No requirement for captions or transcripts on lesson videos. | WCAG 1.2.2, 1.2.3, 1.2.5 | High | 6 |
| X-03 | Dark theme default with custom colours; contrast not verified; motion animations without `prefers-reduced-motion`. | WCAG 1.4.3, 1.4.11, 2.3.3 | Medium | 6 |
| X-04 | Drag-and-drop curriculum builder and quiz types need non-drag alternatives. | WCAG 2.5.7 | Medium | 6 |
| X-05 | Flutter app: semantics labels and text scaling not tested. | WCAG via EN 301 549 | Medium | 6 |

> **Status:** X-01 … X-04 are addressed on branch `phase-6/accessibility-localisation`, and X-05 in part (spoken names for icon buttons; text scaling still needs a device check); see [phases/PHASE_6.md](phases/PHASE_6.md#7-what-was-implemented).

### 3.7 Internationalisation and localisation

| ID | Finding | Standard | Severity | Phase |
|---|---|---|---|---|
| N-01 | Only ~13 of 37 pages use the translation system; the rest are hard-coded English. | i18n best practice | High | 6 |
| N-02 | Afaan Oromoo, Tigrinya, Arabic, French, Spanish, German have ~15-45 strings each; Arabic has no RTL layout. | Unicode CLDR, W3C i18n | High | 6 |
| N-03 | `<html lang="am">` fixed regardless of chosen language; no locale routing or `hreflang`. | WCAG 3.1.1, SEO | Medium | 6 |
| N-04 | Dates, numbers and currency formatted ad hoc; no Ethiopian calendar option; only ETB supported. | CLDR / ICU MessageFormat, ISO 4217 | Medium | 6 / 9 |
| N-05 | Mobile app has no localisation at all. | Flutter `intl`/ARB | Medium | 6 |
| N-06 | Times: availability slots are UTC timestamps, but there is no stored user time zone for reminders and display. | IANA tz | Medium | 6 |

> **Status:** N-01 … N-06 are addressed on branch `phase-6/accessibility-localisation`, with translations beyond English still to be completed by translators and mobile screens past navigation and sign-in still to move to the ARB files; see [phases/PHASE_6.md](phases/PHASE_6.md#7-what-was-implemented).

### 3.8 Privacy and data protection

| ID | Finding | Standard | Severity | Phase |
|---|---|---|---|---|
| D-01 | No self-service data export or account deletion. | GDPR Art. 15, 17, 20; Ethiopia PDP Proclamation 1321/2024 | High | 7 |
| D-02 | Fayda number, TIN, KYC data and payout account details stored in plain text. | GDPR Art. 32, ASVS V6 | High | 7 |
| D-03 | No consent or legal-basis records (marketing, cookies, terms version accepted). | GDPR Art. 6-7, ePrivacy | Medium | 7 |
| D-04 | No retention schedule; access logs, session events, KYC documents kept forever. | GDPR Art. 5(1)(e) | Medium | 7 |
| D-05 | No age gate or parental consent path, while national-exam content targets under-18s. | GDPR Art. 8, COPPA (for US users) | Medium | 7 |
| D-06 | No privacy policy, terms, or records of processing in the product. | GDPR Art. 13, 30 | Medium | 7 |
| D-07 | Public instructor and course endpoints return the whole instructor profile (KYC application, Fayda number, TIN, ID document keys) and the instructor's email. Found during phase 7. | GDPR Art. 5(1)(f), 25, 32 | Critical | 7 |

> **Status:** D-01 … D-07 and the rest of P-09 are addressed on branch `phase-7/privacy-data-protection`, with the legal texts still drafts for a lawyer to finish; see [phases/PHASE_7.md](phases/PHASE_7.md#7-what-was-implemented).

### 3.9 Quality, testing and delivery

| ID | Finding | Standard | Severity | Phase |
|---|---|---|---|---|
| Q-01 | Two unit specs for ~16k lines of backend; no tests for D-auth, web or mobile beyond the Flutter template. | Test pyramid, ISO/IEC 25010 | High | 8 (and in every phase) |
| Q-02 | Regression suite needs a live server and is not run in CI; README claims "194/194 passed" with no CI evidence. | CI gating | High | 8 |
| Q-03 | No integration tests with a real database (Testcontainers), no e2e (Playwright), no coverage threshold. | — | Medium | 8 |
| Q-04 | Two BullMQ processors (`queue/` and `notifications/`) consume the same `notifications` queue with the same job types, so every job is picked by whichever worker grabs it first. Nothing is lost, but the code paths drift apart and are hard to reason about. | `queue/` and `notifications/` processors | Correctness | Medium | 1 |
| Q-05 | Status values are free strings; `awaiting_payment`, `abandoned`, `helper_completed` are not in `common/enums`. | `common/enums` | Type safety | Medium | 3 |
| Q-06 | Redis password from config is ignored by BullMQ connection. | `queue.module.ts` | Configuration | Medium | 1 |
| Q-07 | About 1,050 lint warnings, nearly all from `any` values flowing through services (`no-unsafe-*`). Warnings for now so CI is green; they should be paid down module by module and turned back into errors. | `backend/eslint.config.mjs` | Type safety | Medium | 8 |

### 3.10 Observability, operations and scalability

| ID | Finding | Standard | Severity | Phase |
|---|---|---|---|---|
| O-01 | Logs are unstructured console lines with emoji; no request IDs, no tracing, no metrics, no error tracking. | OpenTelemetry, structured logging | High | 8 |
| O-02 | `/health` mixes liveness and readiness; no graceful drain; workers run inside the API pods. | Kubernetes probes | Medium | 1 / 8 |
| O-03 | Postgres and Redis run as single in-cluster pods; no backups, point-in-time recovery or restore drills. | RPO/RTO, ISO 27001 A.8.13 | Critical before launch | 8 |
| O-04 | K8s manifests lack resource limits/requests review, HPA, PodDisruptionBudget, NetworkPolicy, non-root `securityContext`. | CIS Kubernetes Benchmark | Medium | 8 |
| O-05 | All web pages are client components, so public catalogue and instructor pages render empty for crawlers and slow on 3G. | Core Web Vitals, SEO | Medium | 9 |
| O-06 | Course search uses `contains` filters; the `search_vector` column is never populated. | Postgres FTS | Medium | 9 |
| O-07 | Mobile app base URL hard-coded to localhost; no build flavours, crash reporting or offline downloads. | Mobile release readiness | High | 9 |

## 4. What is already good

* Clear module boundaries in NestJS; global validation with `forbidNonWhitelisted`; consistent error shape.
* Payment confirmation re-verifies with Chapa, checks the amount, and uses a conditional update for exactly-once fulfilment.
* Booking capacity uses a database transaction with a conditional increment.
* KYC gate on teaching; owner checks on quiz and course edits; signed short-lived URLs for private files.
* OAuth tokens for Zoom/Google encrypted with AES-GCM; refresh tokens rotate; OAuth redirect uses a one-time code instead of tokens in the URL.
* Local payment rails and low-bandwidth thinking are real differentiators against international platforms.
