# Phase 7 — Privacy and data protection

Findings: D-01…D-06 and the rest of P-09 in `docs/GAP_ANALYSIS.md`. Targets: GDPR (Articles 5, 6–8, 12–20, 25, 30, 32), Ethiopia's Personal Data Protection Proclamation No. 1321/2024, COPPA for any US learners, and the app-store rules that an account made in an app can be deleted in that app (Apple App Review 5.1.1(v), Google Play account deletion policy).

## 1. What the code did before

- **A live leak (new finding D-07).** The public instructor directory (`GET /api/users/instructors`), the public instructor profile and the public course list and course page return the whole `instructor_profiles` row. That row holds `kyc_data` (legal name, phone, date of birth, home address, ID number, Fayda number, TIN and storage keys of the ID photos and selfie), `fayda_fan_number`, `tin_number` and `kyc_docs`. The course list and course page also include the instructor's `users` row, so their **email address** is public. Anyone can read these without signing in. This is fixed first, on its own commit, because it is the most serious item in the phase.
- **ID and tax numbers in plain text (D-02).** `fayda_fan_number`, `tin_number` and the whole KYC application are plain columns and JSON. The admin KYC list sends every applicant's full application, with signed links to their ID photos, in one response. Payout destinations were already encrypted in phase 3; only re-checking the person before a new destination is used remained of P-09.
- **No export or deletion (D-01).** A user cannot download their data or close their account. The mobile app has no delete option, which the App Store and Google Play require.
- **No consent records (D-03).** Sign-up has no terms checkbox, nothing records which terms or privacy notice a person accepted, and there is no marketing opt-in or opt-out.
- **No retention (D-04).** Content access logs, rate-limit rows, expired and revoked refresh tokens, used reset and verification codes, and rejected KYC documents are kept forever.
- **No age gate (D-05).** National-exam content targets school pupils, but sign-up never asks for age and there is no guardian consent.
- **No legal pages (D-06).** The footer's Privacy and Terms links go to `#`. There is no record of processing activities.

## 2. Standards and the rules they set here

| Topic | Rule used | Source |
|---|---|---|
| Child's age | Ethiopia defines a minor as a data subject under 16; GDPR Art. 8 defaults to 16 (member states 13–16); COPPA protects under-13s | Proclamation 1321/2024; GDPR Art. 8; 16 CFR 312 |
| Access and portability | Copy of the data in a structured, machine-readable format, without undue delay and within one month | GDPR Art. 12(3), 15, 20 |
| Erasure | Delete without undue delay unless a legal obligation requires keeping it (tax and accounting records) | GDPR Art. 17(1), 17(3)(b) |
| Consent | Freely given, specific, recorded, as easy to withdraw as to give; terms and privacy versions kept with the acceptance | GDPR Art. 7(1), 7(3) |
| Security | Encryption of personal data, least access, audit of access | GDPR Art. 32; OWASP ASVS 5.0 V6 and V14 |
| Minimisation | Collect and show only what the purpose needs; public responses carry no private fields | GDPR Art. 5(1)(c), 25 |
| Storage limitation | Each kind of data has a retention period and a job that enforces it | GDPR Art. 5(1)(e) |
| Record of processing | Purposes, categories, recipients, transfers, retention, security | GDPR Art. 30 |
| Breach notification | Regulator within 72 hours | Proclamation 1321/2024 (Ethiopian Communications Authority); GDPR Art. 33 |

Ages, periods and document versions are settings, not code, because the owner's lawyer may choose different values.

## 3. Design

### 3.1 Close the public leak (D-07)

- `PrismaService` already omits private `users` columns everywhere. It now also omits the legacy KYC columns of `instructor_profiles` (`kyc_data`, `kyc_docs`, `fayda_fan_number`, `tin_number`) by default, so a forgotten `include` can never send them again.
- A shared `PUBLIC_INSTRUCTOR_SELECT` and `PUBLIC_USER_SELECT` (id, names, image) replace `include: { instructor: { include: { user: true } } }` in every public course and instructor query, so the instructor's email stays private.
- A test calls the public endpoints against a seeded instructor with KYC data and fails if any response contains the email, the Fayda number, the TIN or a KYC field.

### 3.2 Encrypted KYC (D-02)

A new table `instructor_kyc` (one row per instructor profile) holds the application:

| Column | Purpose |
|---|---|
| `data_encrypted` | the whole application (names, phone, birth date, address, ID type, number and expiry, Fayda number, TIN, education, notes, document keys), AES-256-GCM with its own HKDF key from `ENCRYPTION_KEY` (the `FieldCipher` from phase 3, purpose `kyc`) |
| `fayda_masked`, `tin_masked` | `••••1234`, for lists |
| `fayda_fingerprint`, `tin_fingerprint` | HMAC, so admins see when two applications use the same ID number, without decrypting |
| `submitted_at`, `purge_after` | when the record may be erased (see 3.6) |

`instructor_profiles` keeps only the workflow fields (`kyc_status`, dates, reviewer, rejection reason). Reads:

- `GET /api/users/me/kyc`: the instructor's own application, decrypted, to fill in the form again. Owners may always see their own data.
- `GET /api/admin/kyc`: the queue with masked numbers and the duplicate warning; no ID photos.
- `GET /api/admin/kyc/:profileId`: one application in full with short-lived signed links to the documents. It needs an admin with MFA, and every read is written to the audit log.

`privacy:backfill-kyc` moves existing plain-text applications into `instructor_kyc` and clears the old columns. It is idempotent and prints counts, like `finance:backfill`. A later migration can drop the empty columns.

**Payouts (rest of P-09):** a request to pay to a destination that the instructor has never been paid to before now needs a one-time code sent to their email, as the identity check before money goes somewhere new.

### 3.3 Consent and legal versions (D-03, D-06)

- `consent_records` is append-only (a trigger rejects UPDATE and DELETE, as with the audit log): `user_id`, `purpose` (`terms`, `privacy`, `marketing_email`, `guardian`), `granted`, `version`, `source` (`signup`, `settings`, `prompt`, `guardian_link`), `ip`, `user_agent`, `recorded_at`. The current state of a purpose is its newest row.
- Versions of the terms and privacy notice come from settings (`LEGAL_TERMS_VERSION`, `LEGAL_PRIVACY_VERSION`, default `2026-12-15`). When the owner publishes a new version, signed-in users whose accepted version is older see a notice and must accept before buying, booking or posting again.
- Sign-up (password and Google/Microsoft/Facebook/Apple) records acceptance of the current terms and privacy notice and an optional marketing opt-in. OAuth sign-up has no form, so the web asks once afterwards.
- `GET /api/privacy/consents` and `POST /api/privacy/consents` let the user see and change marketing consent. Withdrawing is one switch, as easy as giving.
- Web pages `/privacy`, `/terms` and `/cookies` show the owner's texts from `web/legal/<doc>.<locale>.md` with the version and date. This phase ships **templates marked as drafts** for the owner's lawyer to complete; the footer links to them. The cookies page lists the cookies the app sets, all strictly necessary, so no cookie banner is needed while there is no analytics or advertising.

### 3.4 Age and guardian consent (D-05)

- Settings: `PRIVACY_CONSENT_AGE` (default 16) and `PRIVACY_MIN_AGE` (default 13).
- Sign-up asks for date of birth. Under 13: no account; the page explains that a parent or guardian can create one. 13 to 15: an account is created with `age_status = minor_pending` and the learner gives a guardian's email; the guardian gets a link (random token, stored as a hash, valid 14 days) to a page that names the learner and asks to approve or refuse. 16 and over: `adult`.
- `users` gains `birth_date` and `age_status` (`unknown`, `adult`, `minor_pending`, `minor_consented`, `minor_refused`). Accounts made before this phase are `unknown` and are asked once.
- Until a guardian approves, a minor can browse and take free lessons but cannot pay, book a session, post a help request, write reviews or Q&A, or apply to teach. A server guard (`@RequireParticipation()`) enforces this, not only the web. A refusal closes the account through the deletion path. Learners move to `adult` on their 16th birthday by the daily job.
- Guardian emails are kept only encrypted in `guardian_consents`, never shown to anyone but the learner.

### 3.5 Export and deletion (D-01)

- **Export:** `GET /api/privacy/export` returns one JSON document, version-tagged, with everything about the user: account and preferences, consents, instructor profile and their own KYC application, enrolments and progress, quiz attempts, certificates, reviews and comments, Q&A, wishlist, follows, bookings, help requests and sessions, purchases, receipts, payouts (masked destinations), xAPI statements, LTI links, sign-in sessions and their own audit events. Secrets (password hash, token hashes, MFA secret) are left out. At most 3 exports per 24 hours; each is audited.
- **Deletion request:** `POST /api/privacy/deletion` emails a 6-digit code; `POST /api/privacy/deletion/confirm` with the code schedules deletion 14 days ahead (`PRIVACY_DELETION_GRACE_DAYS`), signs the user out everywhere and emails a confirmation. `DELETE /api/privacy/deletion` cancels within the grace period. The web shows a banner with the date and a cancel button whenever such a user signs in.
- **Blockers:** deletion is refused while money is in flight (instructor balance above zero, a payout pending or processing, a help session in escrow, an open refund) and the response says what to settle first.
- **Erasure job:** after the grace period, one transaction: names, image, birth date and preferences are cleared, the email becomes `deleted-<id>@deleted.invalid`, status `deleted`; refresh tokens, linked sign-in providers, MFA, wishlist, follows, notifications, consents' IP and user agent, KYC application and documents (also from storage), guardian records and xAPI statements are deleted; reviews, comments and Q&A posts stay but show "Deleted user". Kept under legal hold: transactions, ledger, receipts and credit notes (tax law), and audit log rows (security), which already have no foreign key to the user.

### 3.6 Retention (D-04)

A `privacy` queue runs a daily job at 03:00 Addis Ababa time:

| Data | Kept for | Setting |
|---|---|---|
| Content access logs | 180 days | `RETENTION_ACCESS_LOG_DAYS` |
| Rate-limit records | 7 days | `RETENTION_RATE_LIMIT_DAYS` |
| Refresh tokens after expiry or revocation | 30 days | `RETENTION_SESSION_DAYS` |
| Used or expired reset, verification and deletion codes | 7 days | fixed |
| Rejected KYC application and its documents | 90 days after rejection | `RETENTION_KYC_REJECTED_DAYS` |
| KYC of a closed or deleted instructor | at erasure, unless payouts exist; then 5 years after the last payout | `RETENTION_KYC_AFTER_PAYOUT_DAYS` |
| Unanswered guardian requests | account closed after 30 days | fixed |
| Webhook payload hashes, reconciliation runs | 5 years | `RETENTION_FINANCE_DAYS` |

The same job runs due deletions and moves minors who turn 16 to `adult`. Each run writes counts to the audit log.

### 3.7 Mobile

Settings gets "Download my data" (opens the web export while signed in) and "Delete account" (the same code flow, in the app), as the stores require. Sign-up in the app asks for date of birth and terms acceptance like the web.

### 3.8 Records

`docs/privacy/RECORDS_OF_PROCESSING.md` (Art. 30 table: purposes, legal basis, data, people, recipients including Chapa, Cloudflare R2, the email provider, Google and the other sign-in providers, transfers abroad, retention, security), `docs/privacy/DATA_MAP.md` (every table and column with personal data, its category and retention) and `docs/operations/BREACH_RESPONSE.md` (the 72-hour steps).

## 4. Data model changes

One migration, `20261219000000_phase7_privacy`:

- `users`: `birth_date date`, `age_status varchar(20) default 'unknown'`, `deletion_requested_at`, `deletion_scheduled_for`, `deleted_at` (timestamptz).
- New `instructor_kyc`, `consent_records` (with the append-only trigger), `guardian_consents`, `privacy_requests` (export and deletion requests, codes stored as hashes).
- Index on `users(deletion_scheduled_for)`.

Rollback: the migration only adds; the old KYC columns stay until the backfill has run and a later migration drops them.

## 5. Tests

- Unit: age calculation and boundaries, consent state resolution, KYC encryption and masking, export shape (no secret fields), deletion blockers, erasure plan, retention cut-offs.
- Integration (real Postgres): public endpoints leak nothing; KYC submit then admin read; the consent trigger rejects updates; export of a seeded user; deletion request, confirm, cancel and the erasure job; retention job deletes only old rows; a minor is blocked from checkout until the guardian approves.
- D-auth: sign-up records consents, refuses under-13s, creates a pending minor with a guardian email; OAuth sign-up records `unknown`.
- Web: axe checks for the new pages; `i18n:check` for new messages.

## 6. Out of scope (owner actions)

The final legal texts, the registration and licence with the Ethiopian Communications Authority, naming a data protection contact, contracts with processors (Chapa, Cloudflare, email), and the choice of retention periods after legal advice.

## 7. What was implemented

**The leak (D-07).** Public instructor and course reads now use fixed field lists (`src/common/public-selects.ts`) with no KYC, ID numbers or emails. Prisma leaves the old KYC columns out of every read unless a query names them, so a new endpoint cannot leak them by returning a whole row. An integration test reads every public endpoint and fails on any private field.

**Encrypted KYC (D-02).** The application lives in `instructor_kyc`, encrypted with `FieldCipher` (purpose `kyc`), with masked Fayda and TIN numbers for lists and HMAC fingerprints to spot the same number on two profiles. The admin queue shows only masked numbers and a warning when a number is shared; the full application, with short-lived links to the ID photos, comes from `GET /api/admin/kyc/:id/application`, which needs two-step sign-in and is written to the audit log. Instructors read their own application from `GET /api/users/me/kyc`. `npm run privacy:backfill-kyc` moves plain-text applications into the encrypted store. Payouts to an account that has never been paid now need a code emailed to the instructor (`428 DESTINATION_CONFIRMATION_REQUIRED`, then `confirmation_code`), which closes the rest of P-09.

**Consent and legal texts (D-03, D-06).** Sign-up on the web and in the app asks for a birth date and agreement to the terms and privacy notice, with marketing off unless ticked. D-auth writes each agreement to `consent_records`, a table a database trigger keeps append-only (only clearing the IP and browser on deletion is allowed). `GET/PUT /api/privacy/consents` show and change the marketing choice. Changing `LEGAL_TERMS_VERSION` or `LEGAL_PRIVACY_VERSION` asks every user to agree again. The web app has `/privacy`, `/terms` and `/cookies`, read from `web/legal/*.en.md`; these are drafts with placeholders for a lawyer to finish.

**Age and parents (D-05).** Under 13 (`PRIVACY_MIN_AGE`) sign-up is refused and no account is made. From 13 to 15 (`PRIVACY_CONSENT_AGE` 16) the account can learn free content, but buying, booking, posting and teaching wait until a parent approves from an emailed link (`/guardian-consent`); the parent's email is stored encrypted and the link as a hash. A refusal closes the account; no answer within `PRIVACY_GUARDIAN_WAIT_DAYS` closes it too. On their 16th birthday (Addis Ababa calendar) a learner becomes an adult. Existing accounts are asked for their age and the terms by a banner; `PRIVACY_PARTICIPATION_GATE=off` lets them keep buying and posting while they are asked.

**Download and deletion (D-01).** `GET /api/privacy/export` returns one JSON file with every table about the person, secrets removed and ID numbers masked, three times a day at most. `POST /api/privacy/deletion` emails a code; confirming it signs the person out everywhere and schedules erasure in 14 days, which they can cancel. Deletion waits while money is owed or a session, booking, payout or refund is open, and says why. The nightly privacy job erases due accounts: sign-in data, tokens, wishlists, follows, LTI links, access logs and parent emails are deleted; reviews and Q&A stay as from a deleted user; finance records stay for tax law; KYC stays to its retention date only if a payout was paid. The mobile app can delete the account in the app, as the stores require.

**Retention (D-04).** The same nightly job (03:00 Addis Ababa time) removes old access logs, rate-limit rows, expired sessions and codes, expired parent links, rejected KYC after `RETENTION_KYC_REJECTED_DAYS`, and KYC past its keep-until date. All periods are settings, checked at start-up.

**Records.** `docs/privacy/DATA_MAP.md`, `docs/privacy/RECORDS_OF_PROCESSING.md`, `docs/operations/BREACH_RESPONSE.md`. New settings are listed in `backend/.env.example` and `D-auth/.env.example`. API contract version 1.2.0.

**Tests.** Unit: age bands and birthdays (29 February), Addis Ababa day, newest consent, masking, export scrubbing, the participation switch, settings checks. Integration on Postgres (16): encrypted storage and masking, public reads leak nothing, backfill, shared-number warning, the append-only trigger, adult and minor flows, parent approval and refusal, under-13 refusal, 16th birthday, export limits, deletion with code, cancel and erasure, blocked deletion while earnings are owed, payout confirmation code, retention. D-auth: sign-up with birth date, consents, under-13 refusal, and the database columns. Web: the new public pages are in the accessibility checks.

## 8. Still open

- **Mobile download.** "Download my data" in the app opens the web page, where the person signs in again; a native download needs a file-saving package, to be added only with the owner's yes.
- **Mobile checks.** Flutter is not installed where this was built; `flutter analyze` runs in CI.
- **Translations.** The new web and app texts are in English; other languages show English until translated.
- **Key rotation.** There is no tool yet to re-encrypt with a new `ENCRYPTION_KEY`.
- **Old KYC columns.** They stay until the backfill has run in production; a later migration drops them.
- **Cookie banner.** Only strictly necessary cookies are used, so no banner is needed today; one is needed before any analytics or advertising cookie is added.

## 9. Owner actions

1. Have a lawyer finish the privacy notice, terms and cookie notice (`web/legal/`), and set `LEGAL_*_VERSION` to the publication date.
2. Register with the Ethiopian Communications Authority and name a data protection contact; fill in the bracketed parts of the records of processing and the breach plan.
3. Sign data processing agreements with Chapa, Cloudflare, the email provider and Google, and decide the safeguard for transfers abroad.
4. Confirm the retention periods with legal advice.
5. Before deploying: run the migration, then `npm run privacy:backfill-kyc`; decide whether to start with `PRIVACY_PARTICIPATION_GATE=off` while existing users are asked for their age.

