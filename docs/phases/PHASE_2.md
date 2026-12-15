# Phase 2 — Identity and access

Closes: A-01 … A-09 and A-11 (see [GAP_ANALYSIS.md](../GAP_ANALYSIS.md)).
Standards: OWASP ASVS 5.0 Level 2 (V6 authentication, V7 session management, V8 authorization, V3 web frontend
security, V16 security logging), RFC 9700 (OAuth 2.0 Security BCP: refresh-token rotation and reuse detection),
RFC 6238 / RFC 4226 (TOTP / HOTP), RFC 8176 (`amr` values), NIST SP 800-63B (passwords, throttling),
OWASP CSRF and Session Management cheat sheets, W3C CSP Level 3.

## What the analysis found

| Area | Today | Risk |
|---|---|---|
| Token storage (web) | Access and refresh tokens in `localStorage`, sent as `Bearer` | Any XSS steals a 30-day session |
| Refresh tokens | Stored in plain text, deleted on rotation; reuse looks like "not found" | A DB read leaks live sessions; a stolen token is never detected |
| Authorization data | Role and email-verified flag read from the 15-minute JWT; no user status | Demotion or ban takes up to 15 min; no way to ban at all |
| OAuth hand-off | One-time code → tokens kept in a process `Map` | Breaks with 2+ replicas; the code can be redeemed by any caller for raw tokens |
| Authentication strength | Password ≥ 8 chars only; IP rate limits only; no MFA | Credential stuffing against single accounts; admins and money handlers have one factor |
| Guards | Two hand-written token parsers (`DAuthGuard`, `AdminGuard`), one inline parser in `courses.controller`, `x-auth-token` accepted | Inconsistent rules; an unguarded route is silently public |
| Unguarded routes | 21 routes in `reviews.controller` read `req.user` without a guard, including 5 **admin** moderation routes; `GET /reviews/admin/reports/pending` returns every report to anyone; `POST /reviews/admin/auto-verify` is callable by anyone | Data exposure, unauthenticated admin actions |
| Email verification | Not required for buying, teaching or posting | Throw-away accounts can pay, sell and spam |
| Audit | No record of KYC decisions, refunds, payouts, role changes or auth events | Nothing to investigate with; fails SOC 2 CC7 / ASVS V16 |
| Help requests (A-11) | `GET /help-requests/:id` returns every bid (amounts, helpers) and the session's meeting link to any signed-in user | Data exposure |
| Dead code | `D-auth/routes`, `models`, `config/passport.js` (old token flow with `x-auth-token`) | Confusion, second auth path |

## Design

### 1. Session model (A-02, A-03)

* **Access token**: HS256 JWT, 15 minutes, verified with a pinned algorithm, issuer `d-auth` and audience `axumia-api`.
  Claims: `sub`/`id`, `email`, `name`, `role`, `isEmailVerified`, `sid` (session id), `tv` (token version), `amr`
  (`pwd`, `otp`, `fed` for federated sign-in), `jti`. Tokens without `sid`/`tv` are rejected, so every session issued
  before this release must sign in once (mobile users see the sign-in screen once).
* **Session = refresh-token family.** Every sign-in starts a family (`family_id` = `sid`). Refresh tokens are 256-bit
  random values; only their SHA-256 hash is stored. Each refresh marks the presented row `used_at` and issues a child in
  the same family.
* **Reuse detection** (RFC 9700 §4.14.2): presenting a token whose row is already used revokes the **whole family**
  and writes an `auth.refresh_reuse_detected` audit event. A 10-second grace window tolerates two browser tabs refreshing
  at the same moment: inside it the late request gets `401 refresh_superseded` and the family stays alive (the tab
  retries with the cookie the winner already received).
* **Lifetimes**: idle 30 days (each refresh), absolute 90 days per family (`session_expires_at`, ASVS 7.3.2).
* **Server-side checks on every API request** (one indexed query): the user exists, `status = 'active'`, the token's
  `tv` equals `users.token_version`, and the session family is not revoked. Role and email-verified status come from
  the database row, not the token, so demotion, suspension, "sign out everywhere" and a single sign-out take effect on
  the next request (ASVS 7.4.1, 8.3.1).
* `token_version` is bumped on password change/reset, suspension, role change and "sign out everywhere".

### 2. Token delivery for the web: cookies, CSRF and CSP (A-01)

Nginx serves the web app and the API from the same origin in production (and `localhost` ports are same-site in
development), so the API itself acts as the token-mediating backend: the browser never sees a token.

* A client asks for cookies with the header `X-Auth-Delivery: cookie` (web). Without it, tokens are returned in the
  JSON body as today (mobile, scripts).
* Cookies (production names use the `__Host-`/`__Secure-` prefixes; development drops the prefix and `Secure`):
  * access: `__Host-axm_at`, `HttpOnly; Secure; SameSite=Lax; Path=/`, 15 min
  * refresh: `__Secure-axm_rt`, `HttpOnly; Secure; SameSite=Strict; Path=/auth`, 30 days
* When the refresh token arrives in a cookie, the response carries cookies only — never tokens in the body — so script
  running in the page cannot turn a cookie session into a bearer token.
* **CSRF** (OWASP "signed token" pattern, no CSRF cookie): `random.HMAC(key, sid.random)`, bound to the session id.
  D-auth returns it in the body of every cookie-session response (sign-in, 2-step verify, refresh, OAuth exchange,
  `/auth/me`); the web keeps it in memory only and sends it as `X-CSRF-Token` on every state-changing request.
  The API's global guard and D-auth's account routes check it for cookie-authenticated requests; bearer requests
  need none. Refresh and sign-out by cookie take no CSRF header (a page reload loses the in-memory token); they are
  protected by `SameSite=Strict` on the refresh cookie plus an `Origin` allow-list (`FRONTEND_URL`).
* `Authorization: Bearer` wins when present; an invalid bearer token is a 401 (no silent fallback to the cookie).
  `x-auth-token` is no longer accepted anywhere.
* **CSP** (web, `src/proxy.ts`): per-request nonce with `'strict-dynamic'`, `object-src 'none'`, `base-uri 'self'`,
  `frame-ancestors 'none'`, `form-action 'self'`, explicit `connect-src`, `img-src`, `frame-src` (YouTube) and
  `font-src` lists. `CSP_REPORT_ONLY=true` switches to report-only for a first rollout. Extra headers: HSTS (production),
  `Referrer-Policy`, `X-Content-Type-Options`, `Permissions-Policy`.

### 3. OAuth hand-off (A-04)

* One-time codes live in Redis (`GETDEL`, 60 s TTL) behind a small `OAuthCodeStore` interface; the in-memory store is kept
  for the standalone D-auth demo and tests only.
* A code stores the user id and `amr`, never tokens; tokens are minted when it is redeemed.
* The code is **bound to the browser** that finished the provider flow: the callback sets an `HttpOnly` binding cookie
  and stores its hash with the code. Redeeming needs that cookie and always answers with cookies. A code read from the
  URL is useless anywhere else.
* If the user has MFA, the exchange answers `mfaRequired` like a password sign-in.

### 4. Authentication strength (A-05)

* **Passwords** (NIST SP 800-63B §3.1.1.2, ASVS 6.2): 8–64 characters (minimum configurable upwards with
  `PASSWORD_MIN_LENGTH`), at most 72 UTF-8 bytes (bcrypt limit), NFKC-normalised, no composition rules; rejected when on
  a built-in list of common passwords, when they contain the user's email name or the product name, or when found in the
  Have I Been Pwned range API (k-anonymity: only 5 hex characters of the SHA-1 leave the server, padded responses,
  1.5 s timeout, fails open with a warning; `PASSWORD_BREACH_CHECK=false` turns it off).
  NIST 800-63B rev. 4 asks 15 characters for passwords used alone; we keep 8 (ASVS L2 minimum) because MFA is offered to
  everyone and required for admins, and document the trade-off here.
* **Account lockout** (NIST 800-63B §3.2.2): 10 consecutive failures lock the account for 15 minutes; a correct password
  resets the counter. Failures while locked do not extend it. Unknown emails take the same bcrypt time (dummy hash).
* **TOTP MFA** (RFC 6238; SHA-1, 6 digits, 30 s, ±1 step, replay of a used step refused), implemented with Node's
  `crypto`, no new dependency. Secrets are AES-256-GCM encrypted with a key derived (HKDF) from `ENCRYPTION_KEY`.
  Ten single-use recovery codes, stored hashed. Sign-in with MFA returns `{ mfaRequired, mfaToken }` (5-minute signed
  token) and `POST /auth/mfa/verify` completes it; failed codes count towards the lockout.
* **Where MFA is required**: every admin API route and the instructor payout request (`@RequireMfa()`): the session's
  `amr` must include `otp`. Users without MFA get `403 MFA_REQUIRED` and the web app sends them to the security settings.
  Admins can reset a user's MFA (audited) when a device is lost.

### 5. One guard, deny by default (A-06, A-07, A-08)

* New `IdentityModule` (`backend/src/identity`): `SessionAuthService` (extract → verify → load user/session state →
  CSRF check), a global `AuthGuard` (`APP_GUARD`) and decorators:
  * `@Public()` — no sign-in needed; a valid session is still attached for personalised responses.
  * `@Roles(...)` — checked against the role from the database.
  * `@RequireVerifiedEmail()` — `403 EMAIL_NOT_VERIFIED` otherwise. Applied to checkout, course and slot creation,
    booking requests, help requests and bids, reviews, comments, Q&A posts and the instructor application.
  * `@RequireMfa()` — see above.
* Every route is authenticated unless it is marked `@Public()`. The public list is explicit (catalogue reads, reviews
  reads, certificate verification, health, payment and meeting webhooks with their own signature checks, OAuth callbacks).
* `DAuthGuard` and `AdminGuard` keep their names for readability but no longer parse tokens: they assert what the
  global guard established (`AdminGuard` = role `admin` + MFA). The inline parser in `courses.controller` is removed.
* D-auth's own protected routes use the same verifier (`createSessionVerifier`) with the same database checks.
* Review routes get guards; the five admin moderation routes get `AdminGuard`.

### 6. Audit log (A-09)

* `audit_logs` table, append-only: a trigger rejects `UPDATE` and `DELETE` (ASVS 16.4.2).
  Columns: actor id and role, action (`domain.verb`), target type and id, outcome, metadata (JSON, no secrets),
  IP, user agent, request id, time.
* `AuditService.record()` in the API; D-auth writes the same table through its adapter.
* Recorded: sign-in success/failure/lockout, MFA enrol/disable/recovery-code use/admin reset, password change/reset,
  sign out everywhere, refresh reuse; role changes, suspensions, email-verification overrides, KYC decisions, course
  status changes and deletions, category changes, payout decisions, refunds, abandoned-checkout cleanup, queue retries,
  review/comment moderation, report decisions, help-session force-completion.
* `GET /api/admin/audit-logs` (admin + MFA) with filters by actor, action, target and date.

### 7. Help requests (A-11)

`GET /help-requests/:id` returns all bids only to the requester and admins; a tutor sees only their own bid; everyone
else sees the bid count. The session (with its meeting link) is returned only to its two participants and admins.

### 8. Admin user management

`PATCH /api/admin/users/:id/status` (`active` | `suspended`, with a reason) and the existing role change now bump
`token_version`, revoke the user's sessions and write an audit event. An admin cannot suspend or demote themselves.

## Data-model changes (migration `20261214000000_phase2_identity_access`)

* `users`: `status` (check constraint), `token_version`, `failed_login_count`, `locked_until`, `last_login_at`,
  `password_changed_at`.
* `refresh_tokens`: `token` → `token_hash` (existing rows hashed in place with `sha256()`, so current sessions survive the
  migration but are refused by the new `sid` rule until they refresh), `family_id`, `parent_id`, `used_at`, `revoked_at`,
  `revoked_reason`, `session_expires_at`, `amr`, `user_agent`, `ip`, `last_used_at`; index on `family_id`, `user_id`.
* `password_reset_tokens`: `token` → `token_hash` (hashed in place).
* `email_verifications`: `code` → `code_hash`, `attempts` (5 wrong codes invalidate it).
* New `user_mfa_factors`, `mfa_recovery_codes`, `audit_logs` (+ immutability trigger).
* D-auth no longer creates or alters tables at start-up; Prisma migrations own the schema.

**Rollback**: the migration is additive except for the three hashed columns. Rolling back the code means all users sign in
again (refresh tokens can't be un-hashed), which is acceptable; a down script is in the migration folder's README.

## Client changes

* **Web**: no tokens in `localStorage` (old keys are deleted on sign-in). One fetch adapter (`authFetch` in
  `lib/auth.ts`) adds `credentials: 'include'` and the CSRF header for API calls and retries once after a cookie refresh. Pages decide
  "signed in" from the auth context, not from a stored token. Sign-in handles the MFA step; Settings → Security gets
  MFA enrolment (key + `otpauth://` link), recovery codes, sign-out everywhere. OAuth success page redeems the bound code.
* **Mobile**: keeps bearer tokens in secure storage; sign-in handles the MFA step.

## Tests

* D-auth (`node --test`, in-memory adapter, no database): TOTP against the RFC 6238 vectors, base32, password policy,
  breached-password check with a stubbed fetch, CSRF token signing, refresh rotation, reuse detection and grace window,
  lockout, MFA sign-in, OAuth code binding, cookie vs body delivery.
* API (Jest): `SessionAuthService` (bearer vs cookie, invalid bearer, suspended user, stale token version, revoked
  session, CSRF), `AuthGuard` (public, roles, verified email, MFA), `AuditService`, help-request visibility,
  a metadata test that fails if any controller route is neither `@Public()` nor protected.
* Migration applied to an empty Postgres 16 and to a copy with old-style refresh tokens; drift check passes.

## What was implemented

| Item | Change |
|---|---|
| Sessions (D-auth) | Refresh-token families with rotation, 10 s grace for parallel tabs, reuse detection that revokes the family, idle 30 d / absolute 90 d. Tokens stored as SHA-256. Access tokens carry `sid`, `tv`, `amr`. D-auth no longer creates tables. |
| Cookies and CSRF | `X-Auth-Delivery: cookie` gives `HttpOnly` cookies (`__Host-axm_at`, `__Secure-axm_rt`); the CSRF token comes back in response bodies, not a cookie (see §2). |
| Sign-in strength | Passwords: 8–64 by default (`PASSWORD_MIN_LENGTH`), context words and breached passwords refused (HIBP k-anonymity, `PASSWORD_BREACH_CHECK`). Lockout after 10 failures for 15 min. TOTP two-step verification with 10 one-time recovery codes; codes cannot be replayed. OAuth codes in Redis, bound to the browser. |
| API access | Global deny-by-default guard; 27 public routes pinned by `route-access.spec.ts`. Every request checks the database (status, token version, live session), so role changes and suspensions take effect at once. `@Roles`, `@RequireVerifiedEmail` (buying, teaching, posting), `@RequireMfa` (payout requests); admin routes need a 2-step session. |
| Audit | Append-only `audit_logs` (database trigger refuses UPDATE, DELETE, TRUNCATE). Sign-in events, admin actions, refunds, payouts, moderation, access denials. `GET /api/admin/audit-logs`. |
| Admin | Change role and suspend/reactivate, both ending the person's sessions; no self-change. |
| Data exposure | Prisma omits password hashes and lockout fields from every query by default; help-request detail shows other helpers' bids only to the owner and admins. Errors carry a stable `code`. |
| Web | Cookie sessions, 2-step sign-in step (also after Google sign-in), real authenticator set-up in Settings → Security (the old panel showed a hard-coded key), nonce CSP with `'strict-dynamic'` and security headers in `src/proxy.ts`. |
| Mobile | Refresh-token rotation with retry, server sign-out, 2-step sign-in step, `API_BASE_URL` via `--dart-define`. CI gains `flutter analyze`. |

### New and changed settings

| Setting | Where | Meaning |
|---|---|---|
| `TRUST_PROXY` | API | **Required in production.** Number of proxy hops (e.g. `1` behind Nginx) or `loopback`/`linklocal`/`uniquelocal`; client IPs for rate limits and the audit log depend on it. |
| `ADMIN_MFA_REQUIRED` | API | Default on. `false` lets admins in without 2-step; refused in production. |
| `COOKIE_SECURE` | API | `false` only for plain-HTTP local testing; refused in production. |
| `PASSWORD_MIN_LENGTH`, `PASSWORD_BREACH_CHECK` | API | 8–64 (default 8); breach check on by default. |
| `ENCRYPTION_KEY` | API | Now also encrypts TOTP secrets (HKDF-derived key). Keep it stable: changing it turns off everyone's 2-step. |
| `D_AUTH_DB_POOL_MAX` | API | Connections for D-auth's own pool (default 5). |
| `CSP_REPORT_ONLY`, `CSP_REPORT_URI` | Web | Report-only CSP for a first rollout; where to send violation reports. |
| `API_BASE_URL` | Mobile | `--dart-define` for release builds. |

### Actions for the owner after merging

1. Set `TRUST_PROXY=1` (or your hop count) in production before deploying, or the API will not start.
2. Admins and instructors who request payouts need to turn on two-step verification in Settings → Security.
   Admins without it can sign in but are refused on admin pages until they do.
3. Everyone signs in again once: tokens issued before this release have no session id. Existing refresh tokens
   are migrated, so web and mobile sessions usually renew without a prompt.
4. Serve the web app and the API on the same site (e.g. `example.com` and `api.example.com`, or one origin through
   Nginx) so the session cookies are sent; list the web origin(s) in `FRONTEND_URL`.
5. Consider a week with `CSP_REPORT_ONLY=true` and a report endpoint before enforcing the CSP.

### Not done here

* Settings → Security still shows a "delete account" button that only displays a message; real account deletion
  belongs to the privacy phase.
* The mobile code was written without a Flutter toolchain in this environment; the new CI `flutter analyze` job is
  its first compile check.
