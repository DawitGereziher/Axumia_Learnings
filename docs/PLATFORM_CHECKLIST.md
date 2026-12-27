# Axumia Learnings — platform checklist

Every part of the platform, one row each, with where it stands today and what "professional level" means for it.
We go through the parts one at a time, in the order of the **#** column. Each part gets its own pull request
with passing checks, and this file is updated when a part is done.

Read on 27 Dec 2026 from `phase-7/privacy-data-protection` (the newest integrated branch, commit `6249aa3`),
plus the two open pull requests on top of it (#10 leaderboards, #11 course flow).

**Status:** ✅ professional level reached · 🟡 works, gaps listed · 🔴 missing or weak · 🔵 covered by an open pull request

> **Branches.** `main` only has phases 1–3. Phases 4–7 and the feature audit are merged into each other and end on
> `phase-7/privacy-data-protection`, which has no pull request into `main` yet. Until that is merged, every new
> pull request targets `phase-7/privacy-data-protection`, the same as #10 and #11. The suggested order for you:
> merge #10 and #11, then open and merge `phase-7/privacy-data-protection` → `main`, and new work then targets `main`.

---

## Order of work

Launch blockers first (you can't run or trust production without them), then the parts learners see most, then
new features. Change the order whenever you like.

| # | Part | Status | Today | Professional level means | PR |
|---|---|---|---|---|---|
| 1 | **Logging and monitoring** | ✅ | Done in #13: request IDs on every log line, response and error; JSON logs with secrets and emails removed; `/metrics` for Prometheus (requests, payments, queues, process); 8 alerts; Sentry-compatible error tracking | Request IDs, structured logs, metrics, alerts and error tracking. **Needs you:** a log store, Prometheus, `METRICS_TOKEN`, and a Sentry/GlitchTip DSN if you want error tracking | #13 |
| 2 | **Automated tests and CI** | ✅ | Done in #14: the 12 end-to-end API suites pass again (200 checks) and run in CI against the built API, Postgres and Redis; `flutter test` in CI; unit coverage floor; lint warnings capped at 815 so they only go down; README matches CI. Found and fixed a buyer-facing leak of internal payment details | Every layer tested in CI with gates. Next: pay the lint warnings down module by module and raise the coverage floor as parts add tests | #14 |
| 3 | **Deploy and infrastructure** | 🟡 | Dockerfiles run as non-root; K8s has limits and 2 replicas for API and web; Postgres and Redis are single in-cluster pods with no backups; workers run inside the API | Managed Postgres with point-in-time recovery and a restore drill, separate worker deployment, HPA, PodDisruptionBudget, NetworkPolicy, image and dependency scanning in CI. **Needs you:** choice of database and hosting provider | — |
| 4 | **Search and catalogue** | 🟡 | Filters work after the audit; search uses `contains`, the `search_vector` column is never filled | Postgres full-text search with ranking, indexes, Amharic-friendly matching, typo-tolerant suggestions, fast filters and sort | — |
| 5 | **Public pages: SEO and speed** | 🔴 | 47 of 52 web pages are client-only, so crawlers and slow 3G phones see empty pages; no sitemap or robots file; little page metadata | Server-rendered home, catalogue, course, instructor and certificate pages, sitemap and robots, per-page titles and descriptions, Open Graph and course structured data, cache headers, good Core Web Vitals | — |
| 6 | **Localisation** | 🔴 | Web: English 2,455 strings, Amharic 251, Arabic/German/Spanish/French/Afaan Oromo/Tigrinya 80 each (the rest fall back to English). Mobile: English and Amharic only | Every string translated for the languages you choose to launch with, reviewed by a native speaker, dates and money formatted per locale. **Needs you:** which languages launch, and a reviewer | — |
| 7 | **Mobile app release** | 🟡 | Flutter app covers learning, buying, sessions, help, certificates; API address set at build time; no build flavours, crash reporting, push or offline lessons; instructors only get earnings on mobile | Dev/staging/production flavours, crash reporting, store-ready icons, splash, permissions and privacy labels, offline lesson downloads, instructor bookings and course status on mobile | — |
| 8 | **Notifications** | 🟡 | Emails through a queue with retries; in-app inbox on web and mobile; no push; no per-user preferences | Push (Firebase) for the same events as the inbox, notification preferences per channel and type, digest emails, unsubscribe links on every email. **Needs you:** Firebase project | — |
| 9 | **Admin console** | 🟡 | Every admin action exists, but it all lives in one 1,580-line web page | Separate pages per area (users, KYC, courses, money, reports, disputes, queues), search and filters on every list, audit log viewer, role-scoped admin access (support vs finance) | — |
| 10 | **Web design and layout** | 🟡 | Not yet reviewed screen by screen; no browser available here, so screens are judged from code | One design system (colours, type, spacing, buttons, forms, empty and error states), consistent page layout and navigation, checked on phone widths | — |
| 11 | **Sign-up, sign-in and accounts** | ✅ | Phase 2 and the audit: secure cookies, CSRF, MFA, hashed refresh tokens, breached-password check, email verification, Google/Facebook/Microsoft/Apple | Done in code. **Needs you:** Microsoft and Apple credentials (`docs/SIGN_IN_SETUP.md`); native Apple sign-in may be needed for App Store review | — |
| 12 | **Profiles and settings** | 🟡 | Student and instructor settings and mobile edit profile work after the audit | Profile photo upload and crop, public instructor profile polish, time zone and language in one place, account sessions list with "sign out everywhere" | — |
| 13 | **Instructor onboarding and verification (KYC)** | 🟡 | Encrypted KYC, admin approval, teaching gated on approval | Guided onboarding checklist, clear status and rejection reasons, re-submission, payout details step, emails at each step | — |
| 14 | **Privacy and data protection** | ✅ | Phase 7: export, deletion, consent records, retention jobs, age gate, guardian consent, encrypted fields | Done in code. **Needs you:** legal review of the privacy policy and terms | — |
| 15 | **Course creation and editor** | 🔵 | Rebuilt in #11 | Covered by #11 | #11 |
| 16 | **Course page** | 🔵 | Rebuilt in #11 | Covered by #11 | #11 |
| 17 | **Lessons and media** | 🟡 | YouTube, links, PDFs, text, uploaded video (played as the original file), captions and transcripts | HLS transcoding with adaptive quality for slow networks, upload progress and resume, thumbnails. **Needs you:** where transcoding runs | — |
| 18 | **Learning player and progress** | 🟡 | Progress, resume position, locks, completion fixed in the audit | Next/previous lesson, notes, playback speed, keyboard shortcuts, progress that syncs between web and phone | — |
| 19 | **Quizzes and assessments** | ✅ | Phase 4: server-timed attempts, question pools, shuffled questions and options, atomic attempt limits, course version pinning | Done in code; reviewed again when we reach it | — |
| 20 | **Certificates** | ✅ | Random IDs, signed, Open Badges 3.0, public verify page, PDF download | Done in code; reviewed again when we reach it | — |
| 21 | **Leaderboard, XP, streaks and badges** | 🔵 | Rebuilt in #10 | Covered by #10 | #10 |
| 22 | **Reviews and ratings** | 🟡 | Verified-buyer reviews, instructor replies, reports; web and mobile | Rating breakdown, sort and filter, moderation queue with reasons, anti-abuse limits | — |
| 23 | **Lesson Q&A and discussions** | 🟡 | Lesson Q&A on web only | Q&A on mobile, notifications on answers, course-wide discussion board, instructor moderation | — |
| 24 | **Tutoring bookings and live sessions** | 🟡 | Slots, server-set prices, Zoom/Meet links, reminders, auto-complete, no-show refunds, session monitoring for Zoom | Calendar view, time-zone-safe booking, reschedule, ICS invites, Meet monitoring. **Needs you:** Google Workspace credentials for Meet | — |
| 25 | **Help-request marketplace** | 🟡 | Post, bid, accept, pay into escrow, complete, release or dispute; admin resolves | Ratings for helpers, dispute evidence upload, time limits shown, search and filters | — |
| 26 | **Messaging** | 🔴 | Doesn't exist: learners and instructors can't message each other in the app | Direct messages tied to a course, booking or help request, with reporting and blocking. **Needs you:** do you want this? | — |
| 27 | **Checkout, payments and receipts** | ✅ | Phase 3: double-entry ledger, Chapa re-verification, idempotent checkout, coupons, refunds revoke access, receipts, daily reconciliation | Done in code. **Needs you:** live Chapa keys, refund policy text, tax registration details | — |
| 28 | **Instructor earnings and payouts** | 🟡 | Ledger-backed balances, atomic payout locks, destination confirmation code, MFA, admin decisions | Earnings charts by course and month, payout schedule and history export, tax statements | — |
| 29 | **Instructor analytics** | 🔴 | Basic totals only | Per-course enrolments, completion, drop-off by lesson, quiz results, revenue over time | — |
| 30 | **E-learning standards (LTI, SCORM/cmi5, xAPI, QTI)** | ✅ | Phase 5: LTI 1.3 Advantage, package player, xAPI, QTI, published OpenAPI | Done in code; reviewed again when we reach it | — |
| 31 | **Accessibility** | 🟡 | Phase 6: axe checks in CI on public pages, captions required | Axe checks on signed-in pages too, manual keyboard and screen-reader pass of key journeys, accessibility statement | — |
| 32 | **Security** | 🟡 | Phases 1–2 and the audit closed the known holes | Dependency and secret scanning in CI, security headers checked in tests, a written threat model, an outside penetration test before launch | — |
| 33 | **Organisations and teams (B2B)** | 🔴 | Doesn't exist | Organisations with seats, admins, SSO and reports. **Needs you:** is this in scope for launch? | — |
| 34 | **Documentation** | 🟡 | Architecture, gap analysis, roadmap, phase notes, operations notes; README still describes old test numbers | README that matches the code, setup guide, runbooks for incidents, payments and restores | — |

## Done

| # | Part | Pull request | Checks |
|---|---|---|---|
| 1 | Logging and monitoring | #13 | all passing |
| 2 | Automated tests and CI | #14 (on #13) | all passing |

Each part is listed here once its pull request has passing checks; merging is yours. From part 2 on, each pull request is stacked on the one before, so they merge in order without conflicts.
