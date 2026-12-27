# Threat model

What could go wrong on Axumia Learnings, what stops it today, and what still needs work. Written for platform checklist part 32 (December 2026). Review it whenever a new kind of data, money flow or outside system is added, and before the outside penetration test.

The rows use STRIDE: **S**poofing, **T**ampering, **R**epudiation, **I**nformation disclosure, **D**enial of service, **E**levation of privilege.

## What we protect

| Asset | Why it matters |
|---|---|
| Accounts and sessions | Someone signed in as another person can buy, message, teach or see private data |
| Money: payments, the ledger, payouts | Money sent to the wrong place is hard to get back |
| Identity documents (KYC) and payout destinations | Very sensitive personal data |
| Learners' data, above all learners under the consent age | Legal duty (Ethiopia PDP 1321/2024, GDPR Art. 8) and their safety |
| Paid course content | The instructors' income |
| Private messages, dispute evidence | Written for two people and support only |
| The admin console | It can change all of the above |

## Who might attack

- Someone outside with no account, using scripts.
- A signed-in learner trying to get paid content free, change a grade or score, or reach another person's data.
- An instructor trying to inflate earnings or ratings, or to reach learners' data beyond their courses.
- Someone using messaging to harass, scam or move a payment off the platform.
- A compromised or careless admin.
- A malicious package (SCORM or cmi5) or LTI platform.

## Threats and controls

| Area | Threat | STRIDE | What stops it now | Still to do |
|---|---|---|---|---|
| Sign-in | Password guessing, credential stuffing | S | Rate limits on D-auth, lockout, breached-password check, email verification | Bot challenge on repeated failures |
| Sessions | Stolen token, CSRF | S, T | HttpOnly `__Host-` cookies, short access tokens with rotation, CSRF token on writes, token version to sign out everywhere | Device list with "sign out this device" |
| Admin | Admin account taken over, too much power | E | Two-step sign-in required for admins, admin areas limit each admin to their part of the console, audit log of admin actions | Hardware keys for full admins |
| Payments | Fake "paid" callback, replayed webhook | T, S | Chapa webhook HMAC, every payment checked again with Chapa before access, idempotent checkout, double-entry ledger with daily reconciliation | — |
| Payouts | Payout to an attacker's account | T, E | New destination needs an emailed code, two-step sign-in for payouts, destination encrypted and masked, admin review, atomic payout locks | Delay before a new destination's first payout |
| Earnings | Instructor buys their own course or fakes sessions | T | Funds held before release, refunds reverse the ledger, session monitoring flags short or missing sessions | Flag sales where buyer and instructor share a device or payment method |
| KYC | Leak of identity documents | I | Private storage, short signed links, field encryption (`FieldCipher`), KYC admin area only | Delete documents a set time after a decision |
| Paid content | Downloading videos without paying | I | HLS with short playback tokens checked on every playlist, private storage, content requests logged | Watermark with the learner's id |
| Packages | A SCORM or cmi5 package runs script against the API | E, I | Packages served from a separate content host that answers only `/content`, CSP, sandboxed frame | — |
| LTI | Forged launch, a platform reaching other courses | S, E | LTI 1.3 signed launches with nonce and state, per-platform keys, licences per course | — |
| Quizzes and progress | Faking answers, watch time or XP | T | Answers graded on the server, shuffled per attempt, watch time checked against real time, XP anti-tamper checks | — |
| Reviews | Fake or bought reviews | T | Verified-attendance badge, one review per learner per course, reports with auto-flag at three reporters | — |
| Messaging | Harassment, scams, grooming, moving payment off-platform | S, I | Only people who share a course, paid booking or help request; blocking; reports to support with context; learners under the consent age only about bookings and help requests; hourly and daily limits; a safety note in every conversation | Automatic flag on phone numbers and payment words in messages |
| Disputes | Fake evidence, malware in uploads | T | File type checked by its first bytes, 10 MB limit, private storage, signed links, two sides and admins only | Malware scan of uploads |
| Minors | A child signs up or pays without a parent | E | Age gate at sign-up, guardian consent before paying, booking or posting | — |
| Privacy | Data kept or shown longer than needed | I | Data map, export and deletion, retention jobs, phone numbers and email addresses masked in logs | — |
| Web pages | Script injection | T, E | CSP with a fresh nonce per page and `strict-dynamic`, no `unsafe-inline` scripts, user text never rendered as HTML | — |
| API | Denial of service, scraping | D | Per-IP throttles, per-user limits in the database for posting, page sizes capped, file size limits on uploads | A CDN or WAF in front of the API |
| Dependencies | A library with a known hole | T, E | Dependency review on every pull request, an audit of what ships, Dependabot updates, image scan in CI | Two moderate findings left in build tools and the job queue (glob and minimatch under the Nest CLI and the lint tools, cron-parser under BullMQ), which need major upgrades. typescript-eslint stays on 8.72, because 8.74 and later run out of memory linting this code |
| Secrets | A key committed to the repository | I | GitHub secret scanning with push protection, secrets only in k8s secrets | Rotate keys on a schedule |
| Repudiation | "I never did that" | R | Audit log of admin and money actions, ledger entries are never edited, consent records kept as proof | — |

## Tests that guard these

- Backend unit tests (jest) for each service rule, including payments, payouts, messaging, disputes and access checks.
- 13 end-to-end gateway suites against a running API (`backend/test/regression`). Gateway 13 checks security headers, CORS and error bodies.
- Web: axe accessibility checks and `web/e2e/security.spec.ts` for the CSP and security headers.
- CI: dependency review, an audit of what ships, and the container image scan.

## Before launch: the outside penetration test

This needs a company outside the project. Suggested scope:

1. Sign-in, sessions, password reset and two-step sign-in (D-auth and the web).
2. Payments and payouts, including the Chapa callback and webhook, and refunds.
3. Access control between learners, instructors, admins and admin areas, especially for course content, KYC, messages and dispute evidence.
4. File uploads: KYC, course media, packages, dispute evidence.
5. LTI launches and the package player on the content host.
6. The phone app's storage of tokens and its API calls.

Give the testers a staging copy with test Chapa keys, fake data and a test admin. Fix every high finding before launch, and record the rest here.
