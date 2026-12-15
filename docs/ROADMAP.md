# Axumia Learnings — Roadmap to an international-grade release

> Ordered so that each phase makes the next one safe. Finding IDs refer to [GAP_ANALYSIS.md](GAP_ANALYSIS.md).
> Every phase ships as its own branch and pull request, with tests, and leaves CI green.
> Each phase starts with a written design note in `docs/phases/` before code changes.

| # | Phase | Goal | Findings closed | Exit criteria |
|---|---|---|---|---|
| 1 | **Release safety & configuration** | Nothing can fail open in production; the schema changes safely; CI is trustworthy | R-01…R-08, Q-04, Q-06, O-02 (probes) | Validated config module refuses to boot with missing/placeholder secrets in production; mock payments impossible in production; Prisma migrations baseline replaces `db push`; committed secrets and build output removed (secret rotation listed for the owner); rate-limit bypass only via a configured secret and never in production; single notifications consumer; Redis auth honoured; separate liveness/readiness; CI runs `npm ci`, lint (no `--fix`), type check, build and unit tests for backend, D-auth and web |
| 2 | **Identity & access** | Sessions and permissions meet OWASP ASVS 5.0 Level 2 | A-01…A-09 | httpOnly, Secure, SameSite cookies for the web (BFF pattern) with CSRF protection and a CSP; hashed refresh tokens with family reuse detection; OAuth codes in Redis; user status and token-version check in the guard; TOTP MFA for admins and instructors; NIST 800-63B password rules with breached-password check; one shared auth guard; every write route guarded; audit log for privileged actions |
| 3 | **Money integrity** | Every birr is traceable and reconcilable | P-01…P-10, Q-05 | Double-entry ledger (accounts, journal entries, postings) with immutable rows; balances derived from the ledger; payouts lock funds atomically; refunds post reversing entries and revoke access; coupons applied and counted; help-session auto-confirm job; webhook hardening and currency check; checkout idempotency keys; daily Chapa reconciliation report; typed status enums |
| 4 | **Learning & assessment integrity** | Results and certificates can be trusted by employers and universities | L-01…L-07 | Server-timed attempts; exact/normalised grading with accepted-answer lists; atomic attempt limits; question banks and randomisation; certificates with random IDs, signed, exportable as Open Badges 3.0 / W3C Verifiable Credentials; course version pinning for enrolled learners; plausibility checks on progress |
| 5 | **Interoperability** | Axumia plugs into the world's LMS ecosystem | I-01…I-05 | LTI 1.3 tool provider (launch, Deep Linking, Assignment & Grade Services, NRPS); xAPI statement emitter with optional external LRS; cmi5/SCORM package import (player in a sandboxed iframe); QTI 3.0 import/export; published, versioned OpenAPI 3.1 contract |
| 6 | **Accessibility & localisation** | WCAG 2.2 AA and full multilingual support | X-01…X-05, N-01…N-06 | Automated axe checks in CI and a manual audit of key journeys; captions/transcripts required for published video lessons; all web strings in ICU message catalogues with locale routing, `hreflang` and correct `lang`/`dir` (RTL for Arabic); per-user time zone and locale formatting; optional Ethiopian calendar display; Flutter localisation with ARB files |
| 7 | **Privacy & data protection** | Compliant with GDPR and Ethiopia's Personal Data Protection Proclamation | D-01…D-06, P-09 | Self-service data export and deletion with legal-hold exceptions; field-level encryption for Fayda/TIN/KYC/payout details; consent and terms-version records; retention jobs; age gate and guardian consent; privacy policy, terms and records of processing |
| 8 | **Quality, observability & operations** | Production can be run, watched and recovered | Q-01…Q-03, O-01…O-04, R-09 | Unit + integration (Testcontainers) + e2e (Playwright) suites with coverage gates; regression suite in CI; structured JSON logs with request IDs; OpenTelemetry traces and metrics; error tracking; SLOs and alerts; managed Postgres with PITR and restore drill; separate worker deployment; hardened K8s (limits, HPA, PDB, NetworkPolicy, non-root); dependency, secret and image scanning with SBOM; staging environment and gated deploy workflow |
| 9 | **Performance & reach** | Fast on 3G, findable, and ready for app stores | L-08, O-05…O-07, N-04 | Server-rendered public pages with structured data; Postgres full-text search (or Meilisearch) with indexes; caching and CDN headers; real HLS transcoding option for non-YouTube video; mobile build flavours, crash reporting, offline lesson downloads; multi-currency display |
| 10 | **Feature parity** | Match what international buyers expect | L-05, A-10 | Gradebook and grade export; discussion forums and cohorts; learning paths; notification preferences; organisations/B2B tenants with SAML/OIDC SSO and SCIM; instructor analytics |

## Working method for each phase

1. **Analyse** the phase against the whole codebase and the standards it targets; list every file it touches.
2. **Design** a short plan in `docs/phases/PHASE_N.md`: decisions, data-model changes, migration and rollback, tests.
3. **Implement** on `phase-N/<topic>` with small commits; keep changes inside module boundaries.
4. **Test**: unit tests for new logic, integration tests where the database matters; CI must pass.
5. **Open a pull request** with a before/after description; the owner reviews and merges. Nothing is deployed by Claude.

## Things only the owner can do

* Rotate the leaked `JWT_SECRET` and any other secret that was ever committed, in every environment (Phase 1).
* Provide production secrets (Chapa keys, R2, SMTP, OAuth) through a secret manager, not files.
* Choose a managed Postgres/Redis provider and backup policy (Phase 8).
* Legal texts: privacy policy, terms, refund policy, tax registration details (Phases 3 and 7).
