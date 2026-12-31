# Data map

What personal data Axumia Learnings holds, where it lives, who can see it, how long it stays and what happens when someone downloads their data or deletes their account. Written for phase 7; keep it current when a table or a processor changes.

Legend: **Enc** = encrypted in the database with `FieldCipher` (AES-256-GCM, one key per purpose derived from `ENCRYPTION_KEY`). **Export** = included in "Download my data". **Erase** = what account deletion does.

## Identity and sign-in

| Data | Where | Enc | Who sees it | Kept | Export | Erase |
|---|---|---|---|---|---|---|
| Name, email, photo, language, role (and for admins, the console areas they may use) | `users` | no | the person; admins; name and photo on public profiles of instructors | while the account exists | yes | email becomes `deleted-<id>@deleted.invalid`, name and photo cleared |
| Password hash, token version | `users` | hashed | nobody | while the account exists | no (secrets are left out) | cleared |
| Birth date, age status | `users` | no | the person; admins | while the account exists | yes | cleared |
| Sessions, refresh tokens (with the browser, IP address and times of each sign-in) | `refresh_tokens`, D-auth tables | tokens hashed | the person, as their list of signed-in devices (no tokens) | `RETENTION_SESSION_DAYS` after expiry | no | deleted |
| Two-step factors, recovery codes | `user_mfa_factors`, `mfa_recovery_codes` | enc / hashed | nobody | while enabled | no | deleted |
| Google sign-in link | `accounts` | tokens left out | nobody | while linked | provider and id only | deleted |

## Consent and age

| Data | Where | Enc | Who sees it | Kept | Export | Erase |
|---|---|---|---|---|---|---|
| Consent records (terms, privacy notice, marketing; version, time, source) | `consent_records` (append-only) | no | the person; admins | for the life of the record, as proof | yes | rows kept as proof, IP address and browser removed |
| Parent's email and decision | `guardian_consents` | email enc; link stored as a hash | the learner sees a masked email | link: `PRIVACY_GUARDIAN_LINK_DAYS` | yes (masked) | deleted |
| Privacy requests (exports, deletions) | `privacy_requests` | no | the person; admins | as proof of handling | yes | kept, linked to the erased id |
| One-time codes (deletion, new payout account) | `privacy_requests.code_hash` | hashed | nobody | 15 minutes; swept daily | no | deleted |

## Instructors and money

| Data | Where | Enc | Who sees it | Kept | Export | Erase |
|---|---|---|---|---|---|---|
| KYC application (legal name, phone, birth date, address, ID type and number, Fayda FAN, TIN, document keys) | `instructor_kyc` | yes | the instructor; admins with two-step sign-in, each view audited | 5 years after the last paid payout (`RETENTION_KYC_AFTER_PAYOUT_DAYS`); rejected: `RETENTION_KYC_REJECTED_DAYS` | yes, numbers masked | kept to the retention date if any payout was paid, otherwise deleted |
| Fayda and TIN fingerprints (HMAC) | `instructor_kyc` | keyed hash | the system, to spot reuse | with the application | no | with the application |
| ID photos, selfie, certificate | object storage (R2) | at rest by the provider; links signed and short-lived | admins reviewing KYC | with the application | listed by name | deleted with the application |
| Payout account (bank or mobile money number) | `payouts.destination_encrypted` (older rows: `account_details` until the backfill runs) | yes | the instructor; admins processing payouts | `RETENTION_FINANCE_DAYS` | masked | kept with the payout record (tax law) |
| Purchases, transactions, receipts, refunds, ledger | finance tables | no | the person; admins; tax authority on request | `RETENTION_FINANCE_DAYS` | yes | kept (legal duty), linked to the erased id |
| Instructor profile, bio, rates, availability | `instructor_profiles`, `availability_slots` | no | public | while the account exists | yes | profile anonymised; free slots deleted |

## Learning and community

| Data | Where | Who sees it | Kept | Export | Erase |
|---|---|---|---|---|---|
| Enrolments, progress, quiz attempts, certificates | course tables | the person; the course's instructor | while the account exists | yes | certificates stay verifiable under the erased id; the rest kept anonymously for course statistics |
| SCORM, cmi5 and xAPI records, LTI links | package and LTI tables | the person; instructor | while the account exists | yes | launches, xAPI statements and LTI links deleted; attempt scores kept anonymously |
| Reviews, comments, questions, answers, votes, reports | review and Q&A tables | public | while the account exists | yes | kept, shown as from a deleted user |
| Help requests, bids, sessions, bookings | help and booking tables | the people in them | while the account exists | yes | kept for the other party, shown as from a deleted user |
| Help dispute reasons, the helper's answer, and evidence files (pictures or PDFs) | `help_sessions` dispute columns, `help_dispute_evidence`, private storage under `help-disputes/<session>/` | the student, the helper and admins; files by a 10-minute signed link | as long as the session record (it is the record of a payment decision) | yes (the person's own uploads and the dispute text) | kept with the session, like the session itself |
| Lesson notes | `lesson_notes` | the person only | while the account exists, also after access to the course ends | yes | deleted |
| Learning events (answers, finished lessons, reviews, placement results) | `learning_events` | the person; staff in reports only as totals | while the account exists | yes | deleted |
| Skill mastery (what the learner knows, when to review) | `skill_masteries` | the person; their instructors see course totals (phase H) | while the account exists | yes | deleted |
| Practice sessions and their answers | `practice_sessions`, `practice_answers` | the person only | while the account exists | yes (answers via the event stream) | deleted |
| Data saver and reminder choices, the phone for SMS reminders, the linked Telegram chat id and username | `reach_settings` | the person only | until they remove it or the account goes | yes (codes left out) | deleted |
| Reminders and practice questions sent by SMS or Telegram, and whether the answer was right | `channel_prompts` | the person only | while the account exists | yes | deleted |
| Mock exam sittings: questions drawn, answers, score and score by skill | `exam_attempts` | the person; owners and admins of an organisation they belong to see scores | while the account exists | yes | deleted |
| Cohorts joined, live classes attended, study group membership | `cohort_members`, `live_class_attendance`, `study_group_members` | the person; the cohort's instructor and mentors | while the account exists | yes | deleted |
| Study group posts (links, phone numbers and emails removed) | `study_group_posts` | the group's members; the cohort's instructor and mentors | until the author deletes it, the groups are formed again, or the account goes | yes | deleted |
| Handed-in work and peer reviews (reviewers' and authors' names hidden from each other) | `assignment_submissions`, `peer_reviews` | the author; reviewers see the work without the name; instructor and mentors see all | while the account exists | yes | deleted |
| Skill and exam badges: name on the badge, title, score, who supervised, the signed credential (email hashed) | `badges` | the person; anyone with the badge number can verify it | until revoked or the account goes | yes | deleted (stops verifying) |
| Skills profile: address, headline, choices | `skills_profiles` | the person; the public only when they turn it on (never for under-18s) | until they change it or the account goes | yes | deleted |
| Job applications: message, and the name, email, badges and certificates shared | `job_applications` | the person and the employer they applied to | until withdrawn (shared details are cleared) or the account goes | yes | deleted |
| Organisation sign-in link: the identity provider's id for the person, when they last signed in | `org_sso_links` | the person; Axumia staff | until the account goes or the organisation's sign-in is removed | yes | deleted |
| Directory record: the directory's user name and id for the person, whether they are switched on | `org_scim_users` | the person; the organisation through its directory | until the directory deletes it or the account goes | yes | deleted |
| Experiment versions seen: which version and when (never for under-18s) | `experiment_exposures` | Axumia staff, as results per version | until the experiment is deleted or the account goes | yes | deleted |
| Course reminders: which course and when the last reminder went | `learning_nudges` | the person (as the reminder) | until the account goes | yes | deleted |
| Organisation billing details and invoices (the organisation's, not a person's) | `org_billing_profiles`, `org_invoices` | the organisation's owners and admins; Axumia staff | invoices kept as tax records | n/a | kept |
| Questions asked to the tutor and its answers, ratings and reports (phone numbers and emails removed before saving) | `tutor_conversations`, `tutor_messages` | the person; admins see reported answers only | until the person deletes the conversation or the account goes | yes | deleted |
| AI use per day (number of requests and tokens), for daily limits and cost | `ai_usage` | admins, as totals | while the account exists | yes | deleted |
| Private messages, who someone blocked, message reports | `conversations`, `direct_messages`, `user_blocks`, `direct_message_reports` | the two people in the conversation; support sees a reported message and the messages within an hour of it | while the account exists; a removed message keeps no text | yes (messages sent, blocks, reports made) | text of messages they sent is cleared, blocks and their reports deleted |
| Organisation membership, invitations and the courses an organisation gave | `org_members`, `org_invites`, `org_enrollments` | the person; the organisation's owners and admins also see their name, email and progress in those courses (the invitation says so before they join); admins | while they are a member; invitations expire after 14 days | yes (memberships and courses given) | memberships, courses given and invitations to their address are deleted |
| Wishlist, follows, XP, badges | their tables | the person | while the account exists | yes | deleted (wishlist, follows) or kept anonymously |
| Notifications inbox, notification settings (kinds turned off, digest choice) | `notifications`, `notification_settings` | the person | inbox entries while the account exists; settings until changed | yes | deleted |
| Phone and browser push registrations (Firebase token, platform, last seen) | `push_devices` | nobody (the system sends to it) | until the app is removed, the person signs out of push, or Firebase says the token is gone | yes, without the token | deleted |
| Lesson videos and their streaming copies (HLS in several qualities, a poster frame) | object storage (R2), `course_lessons.hls_key` and `poster_key` | learners of the course, by links that expire (6 hours) | while the lesson exists; the copy of a replaced video is deleted when the new one is ready | no | streaming copies deleted with the lesson |
| Content access log (IP, time, lesson) | `content_access_logs` | admins (piracy checks) | `RETENTION_ACCESS_LOG_DAYS` | yes | deleted |
| Audit log | `audit_logs` | admins | for the life of the log | entries about the person | kept (security record) |
| Server logs and error reports (request ID, route, status, time taken, user ID; never email, IP, body or query) | log store and error tracking (outside the database; see `docs/operations/OBSERVABILITY.md`) | in transit | operators | the log store's retention, set to 30 days or less | no | expire with the log store |
| Rate-limit counters | `rate_limit_records` | nobody | `RETENTION_RATE_LIMIT_DAYS` | no | expire |

## Processors (people outside Axumia that handle this data)

| Processor | What they get | Why |
|---|---|---|
| Chapa | name, email, amount, payout account | card and mobile-money payments and payouts |
| Cloudflare (R2 storage, CDN) | uploaded files, KYC documents, course media; IP addresses in transit | storage and delivery |
| Email provider (`SMTP_HOST`) | email address, message text | sign-up, codes, receipts, parent consent emails |
| Google | email (only for people who sign in with Google) | sign-in |
| Google Firebase Cloud Messaging (only when `FCM_SERVICE_ACCOUNT_JSON` is set) | device push token, notification title and text, a link inside the app | push notifications to phones |
| YouTube | instructor's linked channel token | video hosting chosen by the instructor |
| Error tracking (`SENTRY_DSN`, only when set) | error message and stack, route, request ID, user ID | finding and fixing server errors |
| Crash reports from the web and phone apps (`POST /api/telemetry/client-errors`) | error type, message and stack with emails, tokens and query strings removed; route pattern or screen; app version; platform. No user, address or IP | finding and fixing app errors; kept as log lines and, when `SENTRY_DSN` is set, in error tracking |
| Telegram | Telegram chat id, review questions and answers sent in the chat | review reminders and the mini app (docs/REACH.md) |
| AI provider (only when AI_PROVIDER is live and AI_DATA_TRANSFER_APPROVED=true) | tutor questions and the matching course text, with phone numbers and emails removed | the AI tutor and instructor co-pilot (docs/AI_TUTOR.md) |

Each needs a data processing agreement and, for Cloudflare, Google and YouTube, a note on transfer outside Ethiopia. See RECORDS_OF_PROCESSING.md.
