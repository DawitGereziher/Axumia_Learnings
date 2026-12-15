# Phase 5 — Interoperability

> Closes I-01 … I-05 from [GAP_ANALYSIS.md](../GAP_ANALYSIS.md). Branch `phase-5/interoperability`, stacked on phase 4.
> Goal: a university can put an Axumia course inside its own LMS and get grades back; learning records leave Axumia in the format every learning-records system reads; courses built elsewhere (SCORM, cmi5) and question banks (QTI) come in; partners build against a published API contract.

## 1. What the code did before

| Area | Before | Finding |
|---|---|---|
| LMS integration | None. A course could only be used on axumia's own site and app. | I-01 |
| Learning records | Progress, quiz and certificate events stayed in Axumia's own tables. Nothing could be sent to a Learning Record Store (LRS), and learners could not export their record. | I-02 |
| Packaged courses | Only lessons made in Axumia (video, YouTube, PDF, text, quiz). SCORM 1.2, SCORM 2004 and cmi5 packages from authoring tools (Articulate, iSpring, Captivate) could not be used. | I-03 |
| Question banks | Questions were typed in one by one. No import or export. | I-04 |
| API contract | Swagger UI only outside production, OpenAPI 3.0, version "1.0" never changed, no published file, nothing to tell partners when the contract changes. | I-05 |

## 2. Standards used

* **1EdTech LTI 1.3 Core** (OIDC third-party login, `id_token` launch, platform JWKS, message and claim rules), **LTI Advantage**: **Deep Linking 2.0**, **Assignment and Grade Services 2.0** (line items, scores), **Names and Role Provisioning Services 2.0**; **1EdTech Security Framework 1.1** (RFC 7523 client-credentials grant with a signed JWT assertion).
* **OpenID Connect Core 1.0** (`state`, `nonce`, `form_post`), **RFC 7515/7517/7519/7638** (JWS, JWK, JWT, thumbprint `kid`).
* **xAPI 2.0** (IEEE 9274.1.1-2023): statement structure, `account` actors, ADL verbs and activity types, `X-Experience-API-Version`, StatementResult; **cmi5** (2016 / quartz) launch, `LMS.LaunchData`, fetch URL, defined verbs and session rules.
* **ADL SCORM 1.2** and **SCORM 2004 4th edition**: `imsmanifest.xml`, the run-time API (`API`, `API_1484_11`), the CMI data model elements that carry status, score and suspend data.
* **1EdTech QTI 3.0** (`qti-assessment-item`, `qti-choice-interaction`, `qti-text-entry-interaction`, `qti-response-declaration` with `match_correct`) and **IMS Content Packaging 1.2** for the export zip.
* **OpenAPI 3.1** and **Semantic Versioning 2.0** for the partner contract.
* **OWASP ASVS 5.0** V12 (file upload: size and count limits, path traversal, zip bombs), V13 (API), V14 (separate origin for untrusted content), and the **OWASP XXE Prevention Cheat Sheet** (no DTDs, no entity expansion).

## 3. Design

### 3.1 LTI 1.3 tool (I-01)

Axumia is the **tool**; a university LMS (Moodle, Canvas, Blackboard, Brightspace) is the **platform**.

* **Registration.** An admin registers a platform: issuer, client id, deployment ids, login URL, token URL, JWKS URL, and the courses the institution has licensed. Axumia publishes its own key set at `GET /lti/jwks` and a setup page with the values the LMS admin needs (login URL, launch URL, deep-linking URL, JWKS URL). The tool key is a new setting, `LTI_TOOL_PRIVATE_KEY` (RSA ≥ 2048, required in production only when a platform is active).
* **Login** (`GET|POST /lti/login`). Checks the issuer and client id are registered, creates a single-use `state` and `nonce` (10 minutes), stores their hashes, sets a `SameSite=None; Secure; Partitioned` state cookie when the browser allows it, and redirects to the platform with `response_mode=form_post`, `prompt=none`.
* **Launch** (`POST /lti/launch`). Verifies the `id_token` with the platform's JWKS (cached, refetched once on an unknown `kid`): RS256 only, `iss`, `aud` contains the client id and `azp` matches when there are several audiences, `exp`/`iat` with 60 s leeway, `nonce` used once, `deployment_id` registered, `version` 1.3.0, a known `message_type`, `target_link_uri` on our own launch URL. The state cookie must match when present; when the browser sent none (third-party iframe), the single-use server-side state is the binding and the launch is recorded as cookieless.
* **Identity.** A launch maps `(platform, sub)` to an Axumia account. Existing Axumia accounts are **never** matched by email, because the LMS controls that claim: a platform could otherwise sign into anyone's account. A new learner gets an account with no password, role `student`, and an `.invalid` placeholder address when the LMS sends no email, which the mailer never writes to.
* **Access.** A resource link points to a course (or a lesson in it). The launch grants a free course enrolment only when that course is licensed to the platform; removing the licence revokes the enrolments it created. Platform roles never grant Axumia instructor or admin roles.
* **Session.** Browsers block cookies in a cross-site iframe, so the launch hands a one-time code (2 minutes, single use, stored as a hash) to the web app in the URL **fragment** (never sent to servers or in `Referer`). The web app exchanges it at `POST /lti/session` for a D-auth session delivered in the response body and kept in memory only, with `amr: ["lti"]`. A full-window launch can use cookies as usual.
* **Deep Linking.** An `LtiDeepLinkingRequest` from a user with an instructor-type LMS role opens a picker of licensed courses. The tool returns a signed `LtiDeepLinkingResponse` JWT (our key, `kid`) with `ltiResourceLink` items and a `lineItem` so the LMS creates a gradebook column.
* **Grades (AGS).** When a launched learner's course completion or a launched quiz's result changes, a score (`scoreGiven`, `scoreMaximum`, `activityProgress`, `gradingProgress`, millisecond `timestamp`) is queued and posted to the line item. Access tokens come from the platform's token URL with an RS256 client assertion and are cached until 60 s before expiry.
* **Rosters (NRPS).** `GET /api/lti/contexts/:id/members` for a registered context, paging with the `Link` header, so an institution admin can check who is enrolled.

### 3.2 xAPI 2.0 records (I-02)

* One table, `xapi_statements`, holds every statement Axumia makes or accepts (statement id is the primary key, so a repeat is ignored, as xAPI requires).
* Statements are written as part of each event (quiz results inside the submission's own transaction; lesson, course and certificate events right after their change is saved, where a failure is logged and never undoes the learner's progress): lesson completed, quiz attempted/passed/failed (with scaled score and duration), course completed, certificate earned. Actors use an `account` (`homePage` = our site, `name` = the user id), never an email.
* When `XAPI_LRS_ENDPOINT` is set, a BullMQ worker forwards unsent statements in batches of 50 with Basic auth and `X-Experience-API-Version: 2.0.0`, with exponential retries. A sweep every minute catches anything missed.
* Learners export their own statements (`GET /api/xapi/statements`, StatementResult with `more` paging). Admins export by course.

### 3.3 cmi5 and SCORM packages (I-03)

* **Import.** An instructor uploads a zip (≤ 500 MB, ≤ 5,000 files, ≤ 2 GB unpacked, no absolute paths or `..`, no links). The manifest decides the kind: `cmi5.xml` → cmi5; `imsmanifest.xml` with schema version 1.2 → SCORM 1.2, otherwise SCORM 2004. The launch file must exist in the zip. Files go to object storage under `packages/<id>/`. The lesson becomes `content_type = package`.
* **Separate origin.** Package files are untrusted HTML and JavaScript. They are served only from `CONTENT_ORIGIN`, which must differ from the web and API origins in production, under a launch token path (`/content/p/<token>/…`), with `frame-ancestors` limited to the web origin. The web app embeds them in a sandboxed iframe.
* **SCORM run-time.** A small wrapper page on the content origin provides `window.API` (1.2) and `window.API_1484_11` (2004), keeps the CMI data in memory, and commits status, score, location, suspend data and session time to the API with the launch token. Completion follows the package (`completed`/`passed` in 1.2; `completion_status`/`success_status` in 2004).
* **cmi5 run-time.** Before launch the LMS writes the `launched` statement and the `LMS.LaunchData` state; the AU receives `endpoint`, `fetch`, `actor`, `registration` and `activityId`. Axumia acts as the LRS for that session: the fetch URL returns a single-use token, and the statement and state endpoints accept only the launched actor and registration. Completion follows the AU's `moveOn` (`Completed`, `Passed`, `CompletedAndPassed`, `CompletedOrPassed`, `NotApplicable`), after which the LMS writes `satisfied`.
* Package completion counts as lesson completion in progress, gating and certificates.

### 3.4 QTI 3.0 (I-04)

* **Export** a quiz as a content package zip: `imsmanifest.xml` plus one `qti-assessment-item` per question (choice for multiple-choice and true/false, text entry for text questions with every accepted answer as a correct value).
* **Import** the same subset from QTI 3.0 (and the equivalent QTI 2.1 elements, which differ only by prefix). Unsupported interactions are listed back, not silently dropped. XML is parsed with DTDs and entities switched off.

### 3.5 API contract (I-05)

* OpenAPI **3.1** document with a semantic version (`API_CONTRACT_VERSION`, starting 1.0.0), served publicly at `GET /api/openapi.json` in every environment and committed as `docs/api/openapi.json`.
* A CI check rebuilds the document and fails when it differs from the committed file, so every contract change is reviewed. Swagger UI stays development-only.

## 4. Data model changes (one migration)

* `lti_platforms`, `lti_deployments`, `lti_platform_courses`, `lti_login_states`, `lti_user_links`, `lti_resource_links`, `lti_launch_codes`, `lti_grade_links`.
* `xapi_statements`, `content_packages`, `package_launches`, `package_attempts` (CMI and cmi5 state).
* `course_lessons.package_id`. `content_type` accepts `package`.
* Rollback: the migration only adds tables and one nullable column; dropping them restores phase 4.

## 5. Tests

* Unit: id_token validation (each rejected claim), deep-linking JWT, client assertion, score payload and line-item URL handling, xAPI statement builders, zip safety (traversal, bomb, count), manifest parsing for the three kinds, SCORM status mapping, cmi5 moveOn, QTI round trip.
* Database: a full launch with a mock platform (login → launch → session code → enrolment), licence removal revoking access, a launched learner's completion queuing a score, statements written in the event's transaction, package attempt completion completing the lesson.
* CI: OpenAPI drift check.

## 6. New settings

| Setting | Required | Purpose |
|---|---|---|
| `LTI_TOOL_PRIVATE_KEY` | production, when LTI is used | RSA key that signs deep-linking responses and client assertions |
| `XAPI_LRS_ENDPOINT`, `XAPI_LRS_USERNAME`, `XAPI_LRS_PASSWORD` | no | Forward statements to an outside LRS |
| `CONTENT_ORIGIN` | production, when packages are used | Separate origin that serves package files |
| `API_CONTRACT_VERSION` | no (1.0.0) | Version in the published contract |
| `OUTBOUND_ALLOW_PRIVATE` | no; refused in production | Lets development and tests call LTI platforms on private addresses |

## 7. Out of scope here

* Axumia as an LTI **platform** launching outside tools (phase 10, with organisations).
* LTI 1.1, Caliper, Common Cartridge, SCORM sequencing and navigation beyond single-SCO packages (multi-SCO packages launch their first item).
* Institutional licence pricing and seat billing (phase 10, B2B).
