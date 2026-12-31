# Records of processing

The record a controller keeps of why and how it handles personal data. Ethiopia's Personal Data Protection Proclamation No. 1321/2024 asks for one, as GDPR Article 30 does. This is a draft from the code as of phase 7; the owner fills in the bracketed parts and has it checked by a lawyer.

**Controller:** [Axumia Learnings legal entity, address, registration number]
**Data protection contact:** [name and email]
**Registration with the Ethiopian Communications Authority:** [number and date]

| # | Activity | Purpose | Legal basis | People | Data | Recipients | Kept |
|---|---|---|---|---|---|---|---|
| 1 | Accounts and sign-in | Let people use the service securely | Contract | Learners, instructors, admins | name, email, password hash, sessions, two-step factors, language | email provider; Google (if chosen) | while the account exists; sessions `RETENTION_SESSION_DAYS` |
| 2 | Age check and parent consent | Protect children; Proclamation 1321/2024 consent for under 16 | Legal duty; consent of the parent | Learners and their parents | birth date, age status, parent's email (encrypted), decision | email provider | parent link `PRIVACY_GUARDIAN_LINK_DAYS`; unapproved accounts close after `PRIVACY_GUARDIAN_WAIT_DAYS` |
| 3 | Terms and privacy agreement | Show which terms each person accepted | Contract; legal duty to prove consent | Everyone | version, time, source, IP and browser | none | for as long as the record could be needed as proof; IP and browser removed on deletion |
| 4 | Marketing email | News and offers | Consent (opt-in, can be withdrawn) | People who opted in | email, consent record | email provider | until withdrawn |
| 5 | Courses and learning | Deliver courses, track progress, issue certificates | Contract | Learners | enrolments, progress, quiz answers, xAPI, certificates | course instructor (progress only) | while the account exists; certificates stay verifiable |
| 6 | Payments, receipts and refunds | Take payment and keep accounts | Contract; tax law | Buyers | name, email, amounts, receipts | Chapa; tax authority on request | `RETENTION_FINANCE_DAYS` |
| 7 | Instructor identity check (KYC) | Confirm who is paid; prevent fraud | Legal duty (tax and anti-fraud); contract | Instructors | legal name, phone, birth date, address, ID number, Fayda FAN, TIN, ID photos, selfie (all encrypted or in private storage) | admins with two-step sign-in | rejected: `RETENTION_KYC_REJECTED_DAYS`; after a paid payout: `RETENTION_KYC_AFTER_PAYOUT_DAYS` |
| 8 | Instructor payouts | Pay instructors | Contract; tax law | Instructors | payout account (encrypted), amounts | Chapa | `RETENTION_FINANCE_DAYS` |
| 9 | Live sessions, help marketplace, bookings | Connect learners and instructors | Contract | Learners, instructors | requests, bids, messages, times | the other party | while the account exists |
| 10 | Reviews and Q&A | Public feedback | Legitimate interest; contract | Authors | text, rating, votes, reports | public | while the account exists; then shown as from a deleted user |
| 11 | Security and abuse prevention | Protect accounts and content | Legitimate interest | Everyone | IP addresses, access logs, rate-limit counters, audit log | none | access logs `RETENTION_ACCESS_LOG_DAYS`; counters `RETENTION_RATE_LIMIT_DAYS` |
| 12 | Privacy requests | Answer access, download and deletion requests | Legal duty | Requesters | request type, times, outcome | none | as proof of handling |

## Transfers outside Ethiopia

Cloudflare (storage and delivery), Google (sign-in) and YouTube (instructor videos) process data outside Ethiopia. The Proclamation allows this with adequate safeguards or consent. [Owner: confirm the safeguard for each, e.g. contract clauses, and note any approval needed from the Authority.]

## Security measures

- Encryption in transit (TLS) and, for KYC details, payout accounts, parent emails and two-step secrets, field encryption with AES-256-GCM and a separate key per purpose.
- Lists show masked numbers; opening a full KYC application needs an admin with two-step sign-in and is written to the audit log.
- Passwords, codes and tokens stored only as hashes.
- Daily clean-up of expired logs, sessions and codes (privacy queue, 03:00 Addis Ababa time).
- Breach handling: see `docs/operations/BREACH_RESPONSE.md`.

## Rights and how they are met

| Right | How |
|---|---|
| Access and portability | "Download my data" in privacy settings: one JSON file, secrets removed, ID numbers masked; `PRIVACY_EXPORTS_PER_DAY` a day |
| Erasure | "Delete my account": email code, 14-day grace (`PRIVACY_DELETION_GRACE_DAYS`), then erased except what the law requires us to keep (see DATA_MAP.md) |
| Rectification | profile and KYC forms; admins can correct on request |
| Withdraw consent | marketing switch in privacy settings |
| Object, restrict | [Owner: handled by email to the data protection contact for now] |
