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
| 3 | **Deploy and infrastructure** | ✅ | Done in #15: workers run as their own deployment (`APP_ROLE`), autoscaling and disruption budgets, network policies, nightly database backups to object storage, three-host ingress with TLS, production refuses sample hostnames, CI builds and scans every image and validates the manifests. The scan also caught 5 critical remote-code-execution advisories in Next.js, now updated to 16.4.6 | Managed Postgres with point-in-time recovery and a restore drill (`docs/operations/DEPLOYMENT.md`). **Needs you:** choice of database and hosting provider, real hostnames and backup bucket | #15 |
| 4 | **Search and catalogue** | ✅ | Done in #16: ranked full-text search (English stemming plus word-prefix matching that works for Amharic and other scripts), weighted title > subtitle > tags > description, typo fallback with a "similar names" notice, indexes for the catalogue filters and sort, and a Best match sort | Done in code (`docs/SEARCH.md`) | #16 |
| 5 | **Public pages: SEO and speed** | ✅ | Done in #17: course and instructor pages have their own titles, descriptions, link previews (Telegram, WhatsApp, Facebook) and schema.org data; sitemap and robots; private pages kept out of search; the home page picture is 18 KB instead of 442 KB. The course page body still renders in the browser until #11 merges | Render the course page body on the server once #11 merges. **Needs you:** set `SITE_URL` and submit the sitemap to Google Search Console | #17 |
| 6 | **Localisation** | ✅ | Done in #18: the web app is fully in Amharic except the admin console (2,270 of 2,466 texts, from 251) and so is the phone app; CI keeps Amharic complete; partly translated languages are marked in the language menu and left out of search engine links | Emails and notifications follow the reader's language (part 8). **Needs you:** a native Amharic speaker to read it through (`docs/TRANSLATION.md`), and which other languages to complete next | #18 |
| 7 | **Mobile app release** | ✅ | Done in #19: crash reports from the phone and web apps to the API's error tracking, release signing that refuses a debug key, dev, staging and production settings files, HTTPS required in release builds, the real app icon and name, and an Android release build in CI | **Needs you:** the upload key and store listings (`docs/MOBILE_RELEASE.md`). Offline lessons are in part 18; instructor screens on the phone in part 24 | #19 |
| 8 | **Notifications** | ✅ | Done in #20: every notification written in English and Amharic, email and push turned on or off per kind, a daily or weekly summary email, one-click unsubscribe in every email, push through Firebase (off until set up), session times in the reader's time zone | **Needs you:** a Firebase project to switch push on (`docs/NOTIFICATIONS.md`) | #20 |
| 9 | **Admin console** | ✅ | Done in #21: a page per area, admins limited to Support, Identity checks, Finance or Content and enforced on the server, paged lists, an audit log viewer, and a page to release payouts held by flagged sessions (`docs/ADMIN.md`) | — | #21 |
| 10 | **Web design and layout** | ✅ | Done in #22: about 60 screens and the admin console use theme colours, so the light theme no longer shows light text on white; shared loading, empty and error states; a CI check against fixed dark-theme colours; CI checks for sideways scrolling at 360 px and light-theme contrast (`docs/DESIGN_SYSTEM.md`) | **Needs you:** a click through a few screens in the light theme. The course pages and editor move to tokens after #11 | #22 |
| 11 | **Sign-up, sign-in and accounts** | ✅ | Phase 2 and the audit: secure cookies, CSRF, MFA, hashed refresh tokens, breached-password check, email verification, Google/Facebook/Microsoft/Apple | Done in code. **Needs you:** Microsoft and Apple credentials (`docs/SIGN_IN_SETUP.md`); native Apple sign-in may be needed for App Store review | — |
| 12 | **Profiles and settings** | ✅ | Done in #23: the real list of signed-in devices (it was made up), sign out one device or everywhere else, photos cropped, resized and stripped of camera data before upload, plain upload errors; time zone and language were already in one place | — | #23 |
| 13 | **Instructor onboarding and verification (KYC)** | ✅ | Done in #24: a guided checklist (profile, photo, identity check, first course, payout details) on the dashboard and in settings; emails and inbox notices in English and Amharic when an application is submitted, approved or turned down, with the reason; identity-check admins are told of each new application | — | #24 |
| 14 | **Privacy and data protection** | ✅ | Phase 7: export, deletion, consent records, retention jobs, age gate, guardian consent, encrypted fields | Done in code. **Needs you:** legal review of the privacy policy and terms | — |
| 15 | **Course creation and editor** | 🔵 | Rebuilt in #11 | Covered by #11 | #11 |
| 16 | **Course page** | 🔵 | Rebuilt in #11 | Covered by #11 | #11 |
| 17 | **Lessons and media** | ✅ | Done in #25: uploaded videos are turned into streaming copies at 240p to 720p with a poster frame, and play in the quality each learner's connection allows on the web and the phone; the original plays until the copy is ready; instructors see the preparation status; signed playback links expire after 6 hours (`docs/MEDIA.md`) | **Needs you:** a CORS rule on the private storage bucket so Chrome and Firefox can stream, and whether to prepare the videos uploaded before this change. Segments aren't encrypted | #25 |
| 18 | **Learning player and progress** | ✅ | Done in #26: notes saved to the account, so the web and the phone show the same ones (notes kept in a browser move over once), all notes of a course download as one file, playback speed and keyboard shortcuts on the web, and a notes tab, previous and next buttons and speed on the phone. Progress already syncs through the server | **Needs you:** whether to offer offline lessons on the phone, which means deciding how to protect downloaded paid videos | #26 |
| 19 | **Quizzes and assessments** | ✅ | Phase 4 plus #27: "choose all that apply" questions (exact set only, also in QTI), answers saved as the learner goes and graded if time runs out, a results panel for instructors with pass rate and right answers per question, and the review's right answer fixed for shuffled options | — | #27 |
| 20 | **Certificates** | ✅ | Phase 4 plus #28: a My certificates page on the web with PDF download, a link to copy, Add to LinkedIn and the signed credential file; shared links preview as "Name completed Course" and stay out of search; Copy link and Add to LinkedIn on the phone | — | #28 |
| 21 | **Leaderboard, XP, streaks and badges** | 🔵 | Rebuilt in #10 | Covered by #10 | #10 |
| 22 | **Reviews and ratings** | ✅ | Done in #29: reports take a reason (spam, abuse, fake, off topic, personal details, other), three reports flag a review and alert support, hiding records the moderator's reason, settles every open report and tells the reviewer, instructors hear about new reviews, burst limits on writing, reporting, voting and replying, review lists capped at 50 a page. Rating breakdown, sort and filter were already there | Ask for the reason in the admin panel's hide button once #11 merges | #29 |
| 23 | **Lesson Q&A and discussions** | ✅ | Done in #30: Q&A follows course access (free previews stay readable), questions about the whole course, views for all, unanswered and my questions, editing and deleting your own posts, instructors and admins hide or delete posts and pick one best answer, notices for new questions and answers, a posting limit, and a Q&A tab on the phone | — | #30 |
| 24 | **Tutoring bookings and live sessions** | ✅ | Done in #31: students move a booking to another free time of the same kind and price (up to twice, until 24 hours before), the instructor confirms again and is told, and both can add a session to their calendar with an .ics file. Times show in the viewer's own time zone. **Still needs you:** Google Workspace credentials for Meet monitoring | Reschedule and calendar file on the phone | #31 |
| 25 | **Help-request marketplace** | ✅ | Done in #32: a dispute carries the student's reason, the helper's side and evidence files (pictures or PDFs, private), and support's decision and reason reach both. The board searches every open request with budget filters and sorting, bids show the helper's session rating, and both sides see when a session confirms itself | Dispute details on the admin disputes page once #11 merges | #32 |
| 26 | **Messaging** | ✅ | Done in #33: private messages between an enrolled learner and the course's instructor, the two people in a paid booking, or a student and a helper who bid. Either side can block, remove their own messages or report one, and support reviews reports in context. Learners under the consent age message only about bookings and help requests. Notices go out once until read, there are hourly and daily limits, and it works on the website and the phone | Attachments, and live delivery instead of checking every 10 seconds | #33 |
| 27 | **Checkout, payments and receipts** | ✅ | Phase 3: double-entry ledger, Chapa re-verification, idempotent checkout, coupons, refunds revoke access, receipts, daily reconciliation | Done in code. **Needs you:** live Chapa keys, refund policy text, tax registration details | (phase 3) |
| 28 | **Instructor earnings and payouts** | ✅ | Done in #34: net earnings by month for the last year with a table view, totals for each course and service, the days held money becomes available, and a yearly statement to download (every sale, refund, fee and payout with tax withheld), all from the ledger in the instructor's time zone. **Still needs you:** tax registration details before the statement can be an official tax document | Earnings charts on the phone | #34 |
| 29 | **Instructor analytics** | ✅ | Done in #35: a Course analytics page for every course, and a detail page per course with new learners by month, completion, learners active in the last 30 days, how many started and finished each lesson with the lesson where most stop, each quiz's attempts, average score and pass rates, and star ratings. Revenue over time is on the earnings page (#34) | Analytics on the phone | #35 |
| 30 | **E-learning standards (LTI, SCORM/cmi5, xAPI, QTI)** | ✅ | Phase 5, reviewed again for part 30 with nothing to change: LTI 1.3 with deep linking, grades and rosters, per-platform keys; SCORM 1.2, SCORM 2004 and cmi5 packages on a separate content host; xAPI; QTI import and export, including the multiple-choice-with-several-answers type added in #27 | **Needs you:** 1EdTech certification, if you want the logo | (phase 5) |
| 31 | **Accessibility** | ✅ | Done in #36: axe checks now cover signed-in pages (messages, certificates, course analytics, earnings) and a keyboard-only conversation. They found and fixed three real problems: the account button's name, a missing main landmark on earnings, and chart bars screen readers couldn't read. There is now an accessibility statement in English and Amharic, and a guide to the manual pass | **Needs you:** a person to do the manual pass with NVDA, VoiceOver and TalkBack (steps in docs/ACCESSIBILITY.md) | #36 |
| 32 | **Security** | ✅ | Done in #37: CSP and security headers tested on the website and by a 13th gateway suite; dependency audit in CI, with review of new dependencies; Dependabot; phone numbers and email addresses masked in logs; a written threat model | **Needs you:** turn on the dependency graph so new dependencies are reviewed; decide on the 18 high-rated dependency updates; book the outside penetration test (scope in docs/security/THREAT_MODEL.md) | #37 |
| 33 | **Organisations and teams (B2B)** | ✅ | Done in #38: organisations with seats set by an admin, invitations by email that say what the organisation will see, owners and admins, course hand-outs that never touch courses people paid for, and a progress report with a CSV | **Needs you:** single sign-on needs each organisation's identity-provider details; pricing if organisations should buy seats on the site | #38 |
| 34 | **Documentation** | ✅ | Done in #39: a setup guide with every CI check, runbooks for incidents, payments, payouts and restores, a README that matches the code with an index of every document, and the missing settings in .env.example. It also fixed email sign-in, because the code read SMTP_PASS while .env.example said SMTP_PASSWORD | — | #39 |

## Done

| # | Part | Pull request | Checks |
|---|---|---|---|
| 1 | Logging and monitoring | #13 | all passing |
| 2 | Automated tests and CI | #14 (on #13) | all passing |
| 3 | Deploy and infrastructure | #15 (on #14) | all passing |
| 4 | Search and catalogue | #16 (on #15) | all passing |
| 5 | Public pages: SEO and speed | #17 (on #16) | all passing |
| 6 | Localisation | #18 (on #17) | all passing |
| 7 | Mobile app release | #19 (on #18) | all passing |
| 8 | Notifications | #20 (on #19) | all passing |
| 9 | Admin console | #21 (on #20) | all passing |
| 10 | Web design and layout | #22 (on #21) | all passing |
| 12 | Profiles and settings | #23 (on #22) | all passing |
| 13 | Instructor onboarding and verification | #24 (on #23) | all passing |
| 17 | Lessons and media | #25 (on #24) | all passing |
| 18 | Learning player and progress | #26 (on #25) | all passing |
| 19 | Quizzes and assessments | #27 (on #26) | all passing |
| 20 | Certificates | #28 (on #27) | all passing |
| 22 | Reviews and ratings | #29 (on #28) | all passing |
| 23 | Lesson Q&A and discussions | #30 (on #29) | all passing |
| 24 | Tutoring bookings and live sessions | #31 (on #30) | all passing |
| 25 | Help-request marketplace | #32 (on #31) | all passing |
| 26 | Messaging | #33 (on #32) | all passing |
| 28 | Instructor earnings and payouts | #34 (on #33) | all passing |
| 29 | Instructor analytics | #35 (on #34) | all passing |
| 30 | E-learning standards | reviewed, no change | — |
| 31 | Accessibility | #36 (on #35) | all passing |
| 32 | Security | #37 (on #36) | all passing |
| 33 | Organisations and teams | #38 (on #37) | all passing |
| 34 | Documentation | #39 (on #38) | all passing |

Each part is listed here once its pull request has passing checks; merging is yours. From part 2 on, each pull request is stacked on the one before, so they merge in order without conflicts.
