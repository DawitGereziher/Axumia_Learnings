# Phase 4 — Learning and assessment integrity

> Closes L-01 … L-04, L-06, L-07 and the phase 4 part of L-05 from [GAP_ANALYSIS.md](../GAP_ANALYSIS.md). Branch `phase-4/learning-integrity`, stacked on phase 3.
> Goal: a quiz score, a "completed" mark and a certificate can each be trusted by an employer or a university, and checked by them without asking us.

## 1. What the code did before

| Area | Before | Finding |
|---|---|---|
| Quiz timer | `time_limit` was shown in the browser only. The server never knew when an attempt began, so a learner could take an hour on a 10-minute quiz, or read the questions and submit later. | L-01 |
| Grading | Text answers matched with `includes`, so "paris london rome" was right for "Paris". Score was rounded before the pass check, so 69.5% passed a 70% quiz. A multiple-choice question could be saved with a correct index that is not an option. | L-02 |
| Attempt limit | Counted, then inserted. Parallel submits passed the limit. | L-03 |
| Certificates | Numbers were `AXM-<timestamp>-<4 digits>`, guessable and enumerable. Nothing was signed, a refunded learner's certificate still showed "valid", and nothing could be exported as an Open Badge. The learning page *created* a certificate on a GET. The "my certificates" list and the download link called routes that do not exist. The verify page said "Issued by EthioLearn Platform". | L-04 |
| Question bank | One fixed list of questions, same order every time, full answers shown after every attempt. | L-05 |
| Course versions | `version` columns existed but nothing used them. Adding a lesson to a published course made every learner who had finished it "incomplete" again; deleting one changed their requirements silently. | L-06 |
| Progress | The client sent "seconds watched" and the server stored it. One request with `watchedSeconds = duration` completed a video. Any video lesson could also be ticked complete by hand, with full watch credit. Course completion counted progress on unpublished lessons. | L-07 |
| Gating | "Must pass before the next lesson unlocks" was enforced only in the browser. The API served every later lesson. | L-01 (related) |
| Certificate rules | A certificate did not require the course's gating quizzes to be passed. | L-04 (related) |

## 2. Standards used

* **1EdTech Open Badges 3.0** with the **W3C Verifiable Credentials Data Model 2.0**: `OpenBadgeCredential`, `AchievementSubject`, `Achievement`, issuer `Profile`, `validFrom`; secured as a VC-JWT. RS256 is used because OB 3.0 verifiers are required to support it.
* **RFC 7515/7517/7518/7638** (JWS, JWK, JWA, JWK thumbprint) for the signature, the published key set and the key id.
* **Assessment practice in Moodle, Canvas and Coursera**: server-held attempt start and deadline, a short grace for network delay, one open attempt at a time, random draw from a question pool, shuffled options, review options that control when answers are shown.
* **IMS QTI 3.0** response processing rules for text answers (exact match against a list of accepted responses after normalisation), as the basis for the import work in phase 5.
* **OWASP ASVS 5.0** V2 (business logic limits, sequential step enforcement, anti-automation) and V8 (access control on every lesson resource).
* **Content governance** as on Coursera and LinkedIn Learning: the requirements a learner enrolled against do not change under them; newer content is offered, not imposed.

## 3. Design

### 3.1 Quiz attempts (L-01, L-03)

* `POST /api/quizzes/:id/attempts` starts an attempt. The server records `started_at`, `deadline_at` (start + time limit), `attempt_number`, which questions were drawn and in what order, how options were shuffled, and a snapshot of the answer key. If an open attempt exists and has not expired, the same attempt is returned, so a refresh resumes it.
* `POST /api/quizzes/:id/attempt` with `attempt_id` submits it. Submissions after the deadline plus 30 seconds (`QUIZ_SUBMIT_GRACE_SECONDS`) are not graded: the attempt is closed as `expired` with a score of 0 and still counts. Both apps already submit automatically when their timer reaches zero.
* The same route without `attempt_id` keeps working for untimed quizzes with no draw or shuffle (start and submit in one step), so older app builds do not break. For any other quiz it answers `409 QUIZ_ATTEMPT_NOT_STARTED`.
* Attempt numbers are given out under a per learner-and-quiz advisory lock inside the transaction, with a unique index on `(quiz_id, user_id, attempt_number)` and a partial unique index allowing one open attempt. Parallel starts cannot pass the limit.
* Grading uses the snapshot taken at start, so editing a question mid-attempt cannot change that attempt's result.

### 3.2 Grading (L-02)

* Text questions accept the main answer plus an `accepted_answers` list. Both sides are normalised (Unicode NFKC, case folded, trimmed, inner spaces collapsed, surrounding punctuation removed) and must match exactly.
* Pass check uses `earned × 100 ≥ pass_score × total`, so rounding never turns a fail into a pass. The stored score is the rounded-down percentage.
* Saving a multiple-choice question checks that `correct` is an index of an option; true/false options are always `["True", "False"]`.

### 3.3 Question pool and review (L-05, phase 4 part)

* New quiz settings: `questions_per_attempt` (draw N at random from the quiz's questions; empty means all), `shuffle_questions`, `shuffle_options`, and `review_mode`: `after_each_attempt` (today's behaviour, the default), `after_passing`, `after_last_attempt` or `never`.
* When a quiz draws or shuffles, the lesson's quiz endpoint returns the settings and the question count but not the questions; they come with the started attempt. Option indexes the learner sends are mapped back to the original order using the stored shuffle.
* Partial credit, manual grading, rubrics and the gradebook stay in phase 10.

### 3.4 Server-side gating

A `LearningGate` check runs before serving a lesson's video or materials, recording progress, and starting a quiz: every gating quiz on an earlier published lesson of the course must have a passed attempt. Free previews, the instructor and admins pass. The error names the quiz to pass.

### 3.5 Progress plausibility (L-07)

* Watch time can only grow by what real time allows: at most `elapsed since last heartbeat (capped at 120 s) × 2` (the fastest playback speed) `+ 15 s`, or 30 s on the first heartbeat. Anything above that is not counted and is added to `rejected_seconds` on the progress row for review.
* Watch time never goes down.
* Ticking a lesson complete by hand works only for lessons that do not track progress (reading, PDF). Video lessons complete by being watched.
* Course completion counts only the lessons the learner is required to do (see 3.6).

### 3.6 Course versions (L-06)

* `course_versions` stores a snapshot of the published curriculum (sections, lessons, their quizzes and gating flags) and a hash each time a course is published with a changed curriculum. `courses.version` points to the latest.
* Each purchase records the `course_version` the learner enrolled on (a database trigger fills it on insert, so every enrolment path is covered).
* A learner's required lessons are the lessons of their pinned version that still exist and are published. Lessons added later show as new and optional. `POST /api/courses/:id/version/upgrade` lets the learner move to the latest version; their completed lessons keep counting.
* What changed is visible to the learner in the progress response (`pinnedVersion`, `latestVersion`, `newLessons`).
* Lesson content itself still shows the latest edit; versioning covers what is required, which is what completion and certificates depend on.

### 3.7 Certificates (L-04)

* New numbers: `AXM-XXXX-XXXX-XXXX-XXXX`, 80 random bits in Crockford base32. Existing numbers keep working.
* At issue the server stores the recipient name, course title, course version and an Open Badges 3.0 credential signed as a VC-JWT. The stored credential never changes afterwards.
* Endpoints (public unless noted):
  * `GET /api/certificates/verify/:number`: status `valid` or `revoked` (with reason and date), recipient, course, issue date.
  * `GET /api/certificates/:number/credential`: the signed credential (`application/vc+jwt`), or the decoded JSON with `?format=json`.
  * `GET /api/credentials/issuer`: the issuer profile. `GET /api/credentials/jwks.json`: the public key set.
  * `GET /api/certificates` (signed in): my certificates. `GET /api/certificates/courses/:id` (signed in) now only reads; `POST` claims.
  * `GET /api/certificates/:number/download` (signed in, owner): the PDF.
* Eligibility adds: every gating quiz among the required lessons must be passed.
* A full refund revokes the certificate (reason `refunded`). Admins can revoke with a reason.
* The PDF shows the verification address and drops the "secured by R2" claim.
* Signing key: `CREDENTIAL_SIGNING_KEY` (RSA private key, PEM). Required in production. In development a temporary key is generated at start-up with a warning.
* The learner's email is never put in the credential in clear: the subject carries a salted SHA-256 of it, as OB 3.0 allows.

## 4. Data model changes (one migration)

* `quizzes`: `questions_per_attempt`, `shuffle_questions`, `shuffle_options`, `review_mode` (checked).
* `quiz_questions`: `accepted_answers text[]`; type checked.
* `quiz_attempts`: `status` (checked), `attempt_number`, `started_at`, `deadline_at`, `submitted_at`, `question_ids uuid[]`, `option_orders jsonb`, `answer_key jsonb`; `score`, `passed`, `completed_at` become nullable. Existing rows become `submitted` with numbers in date order.
* `lesson_progress`: `rejected_seconds`.
* `course_versions` (new), `course_purchases.course_version` with its insert trigger. Version 1 snapshots are created for every published course and existing purchases are pinned to it.
* `certificates`: `credential_id`, `recipient_name`, `course_title`, `course_version`, `credential_jwt`, `revoked_at`, `revocation_reason`, `revoked_by`.

Rollback: the migration only adds columns, a table, indexes and a trigger. Dropping them restores the old shape; `score`, `passed` and `completed_at` can be made required again once open attempts are removed.

## 5. Tests

* Unit: text normalisation and matching, pass rule, option mapping after shuffle, draw size, review modes, plausibility limits, certificate number format and alphabet, credential shape, JWT signature checked with the public key from the JWKS, snapshot hashing.
* Database (CI): parallel starts respect the limit; one open attempt; late submit expires; resubmit refused; editing a question mid-attempt does not change the grade; gating refuses a later lesson until the quiz is passed; a one-shot progress jump is cut down; pinned learners stay complete when a lesson is added and can upgrade; refund revokes the certificate; verify reports the revocation.

## 6. New settings

| Setting | Default | Meaning |
|---|---|---|
| `CREDENTIAL_SIGNING_KEY` | none (temporary key in development) | RSA private key (PEM) used to sign certificates. Required in production. |
| `CREDENTIAL_ISSUER_NAME` | `Axumia Learnings` | Issuer name in credentials. |
| `QUIZ_SUBMIT_GRACE_SECONDS` | 30 | Network allowance after a quiz deadline. |

## 7. Out of scope here

* Partial credit, manual grading, rubrics, gradebook and export (phase 10).
* QTI import and export, LTI grade passback, xAPI statements (phase 5).
* Proctoring and plagiarism checks.
* Pinning lesson *content* (videos, text) per version.

## 8. What was implemented

All on branch `phase-4/learning-integrity`, one migration (`20261216000000_phase4_learning_integrity`).

**Quiz attempts (L-01, L-03).** `POST /api/quizzes/:id/attempts` starts or resumes an attempt and
returns its questions in the order drawn, with option orders and a server deadline. Submissions
carry `attempt_id`; the server grades against the answer key copied at start, so an instructor's
edit during an attempt does not change its grade. A submission after the deadline plus
`QUIZ_SUBMIT_GRACE_SECONDS` closes the attempt as `expired` with a score of 0. An advisory lock per
learner and quiz plus a partial unique index allow one open attempt, and a conditional update stops
a double submit. Quizzes without a time limit, draw or shuffle still accept the old one-step submit.

**Grading (L-02).** Text answers match an accepted answer exactly after NFKC normalisation, case
folding, whitespace collapsing and trimming of end punctuation. Instructors can list more accepted
answers. Scores round down and the pass rule is exact (`earned × 100 ≥ pass × total`).

**Question pool and review (part of L-05).** Draw N questions per attempt, shuffle questions and
options (CSPRNG), and choose when answers are shown: after each attempt, after passing, after
passing or the last attempt, or never. Manual grading, rubrics and a gradebook stay in phase 10.

**Gating.** A gating quiz locks later lessons on the server: progress, completion, video URLs and
material downloads return 403 `LESSON_LOCKED`. The progress response marks `is_locked` lessons.

**Progress plausibility (L-07).** Watch time may grow by at most the real time since the last
heartbeat (capped at 120 s) at double speed plus 15 s, or 30 s on the first heartbeat. Rejected
seconds are recorded per lesson. Video lessons can no longer be ticked complete by hand.

**Course versions (L-06).** Publishing, and any curriculum change to a published course, records a
snapshot in `course_versions`. A database trigger pins each new purchase to the latest version.
Completion and certificates count the pinned version's lessons that are still published; lessons
added later are optional until the learner calls `POST /api/courses/:id/version/upgrade`. Existing
published courses got version 1 and existing purchases were pinned to it.

**Certificates (L-04).** `GET /api/certificates/courses/:id` only reports (issued, eligible, or what
is missing); `POST` claims. Numbers are 80 random bits in Crockford base32
(`AXM-XXXX-XXXX-XXXX-XXXX`). Name, course title and version are frozen at issue. Each certificate
carries an Open Badges 3.0 credential (VC Data Model 2.0) signed as an RS256 VC-JWT; the recipient
email appears only as a salted SHA-256 hash. Public routes: `/api/certificates/verify/:number`,
`/api/certificates/:number/credential` (`?format=json`), `/api/credentials/issuer`,
`/api/credentials/jwks.json` and `/api/credentials/achievements/:courseId`. The owner downloads the
PDF from `/api/certificates/:number/download`; it is built on request and carries the verification
address. A full refund revokes the certificate (it comes back if the learner buys and completes the
course again); admins can revoke with a reason (`POST /api/certificates/admin/:number/revoke`, audited).
Older certificates get their signed credential the next time the learner claims.

**Clients.** Web: quiz player, quiz builder, learn page (read-only status, reasons, locked and
optional lessons, version switch, authenticated PDF download), my-courses link, verify page
(issuer, revoked state, signed credential). Mobile: quiz sheet uses server attempts and option
indexes (it used to send option text, which never graded as correct), result review follows the
quiz setting, certificate claim errors are shown.

**Tests.** Unit: grading, attempt plans, review modes, watch-time rules, curriculum hashing,
certificate numbers, JWT signing and verification, credential shape, environment checks. Database:
parallel starts open one attempt, grading uses the frozen key, double submit refused, late submit
expires, locked lessons, clamped watch time, version pinning and upgrade, read-only status,
concurrent claims, verify and revoke, and certificate revocation on a full refund.

## 9. Owner actions

* Generate and store the certificate signing key (`openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072`) in the secret manager as `CREDENTIAL_SIGNING_KEY`. Keep a backup: credentials signed with a lost key can still be verified on the site but not by outside tools.
* Decide the default review mode for new quizzes if `after_each_attempt` is too generous.
* Tell instructors that video lessons can no longer be ticked complete by hand.
