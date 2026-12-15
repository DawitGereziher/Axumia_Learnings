# Phase 3 — Money integrity

> Closes P-01 … P-10 and Q-05 from [GAP_ANALYSIS.md](../GAP_ANALYSIS.md). Branch `phase-3/money-integrity`, stacked on phase 2.
> Goal: every birr that enters or leaves Axumia can be traced to a balanced, immutable ledger entry and reconciled against Chapa.

## 1. What the code did before

| Area | Before | Finding |
|---|---|---|
| Records | `transactions` was a mutable status row. Instructor balances were recomputed on every request from purchases, bookings and payouts. | P-01 |
| Earnings | Used today's `PLATFORM_COMMISSION_PERCENT`, not the fee stored at sale. Counted refunded purchases and free enrolments. Ignored help sessions. Scanned every paid booking in the platform. | P-03 |
| Payouts | Balance check and insert were two separate statements, so two parallel requests could both pass. Destination stored in plain text, chosen freshly on every request. | P-02, P-09 |
| Refunds | Any refund, even partial, set the whole transaction to `refunded`. Course access was never removed. Bookings rejected or cancelled by the instructor promised a refund that nothing issued. | P-04 |
| Coupons | Could be validated, but checkout ignored them and `used_count` never moved. | P-05 |
| Help sessions | "Auto-confirms after 24 h" was promised, but no job existed, so money could stay stuck in `helper_completed`. | P-06 |
| Webhook | Accepted a second signature form (HMAC of the secret itself), a constant that can be replayed forever. Currency and `tx_ref` were not checked on verify. | P-07 |
| Operations | No idempotency key on checkout, no reconciliation with Chapa, no hold before earnings become withdrawable. | P-08 |
| Tax and documents | No receipts, no sequential numbering, no withholding. | P-10 |
| Types | Status values were free strings (`awaiting_payment`, `abandoned`, `helper_completed`, `released` were not in the enums). | Q-05 |

## 2. Standards used

* **Double-entry bookkeeping** (IFRS conceptual framework, GAAP): every movement is a journal entry whose postings sum to zero; rows are never edited; corrections are reversing entries.
* **Ledger design used by payment platforms** (Stripe balance transactions, Modern Treasury, Square Books): integer minor units, signed postings, one account per owner and purpose, idempotency key per business event.
* **IETF draft "The Idempotency-Key HTTP Header Field"** for checkout retries.
* **OWASP ASVS 5.0** V2 (business logic: anti-automation, sequential steps, limits), V6 (data protection: payout destinations encrypted at rest), V10/V13 (webhook authenticity, replay).
* **PCI DSS mindset**: no card data touches Axumia (Chapa hosts the checkout); we keep reconciliation and an audit trail.
* **Ethiopian tax practice**: receipts and credit notes carry a gapless, sequential number per series and year; withholding on payments to service providers is configurable. VAT invoices proper need ERCA registration and approved serials, which is the owner's step (see §9).

## 3. Design

### 3.1 New `finance` module

```
src/finance/
  money.ts                    integer minor units, proportional split (pure, tested)
  finance.constants.ts        account codes, entry kinds, job names, settings
  ledger/ledger.service.ts    post(entry) inside a DB transaction, balances, statements
  receipts/receipts.service.ts gapless numbering, receipts and credit notes
  coupons/coupons.service.ts  quote, reserve, redeem, release
  settlement/settlement.service.ts  settle a paid transaction, release earnings, refunds
  payouts/payouts.service.ts  request with a lock, approve, pay, fail, reject
  payouts/payout-destination.ts  validation, encryption, masking
  reconciliation/reconciliation.service.ts  daily checks against Chapa and the ledger
  gateway/chapa.service.ts    moved from payments/ (refund, verify, initiate)
  finance.processor.ts        one worker on the existing `payouts` queue
  finance.scheduler.ts        repeatable jobs
  finance.controller.ts       admin finance endpoints + receipts for owners
```

`PaymentsService` keeps checkout and the webhook but hands every money movement to `SettlementService`. `BookingsService`, `HelpRequestsService` and the monitor call `SettlementService` when work is completed or cancelled. Nothing outside `finance/` writes ledger rows.

### 3.2 Ledger

Tables (append-only, enforced by triggers like `audit_logs` in phase 2):

* `ledger_accounts(id, code unique, type asset|liability|revenue|expense, instructor_id?, currency)`
* `journal_entries(id, entry_number bigserial, kind, idempotency_key unique, description, transaction_id?, refund_id?, payout_id?, instructor_id?, occurred_at, created_by?)`
* `ledger_postings(id, entry_id, account_id, amount_minor bigint, currency)` — debit positive, credit negative.

A deferred constraint trigger rejects any entry whose postings do not sum to zero per currency at commit. Balances are always `SUM(amount_minor)`; nothing stores a balance.

Chart of accounts (platform's point of view):

| Code | Type | Meaning |
|---|---|---|
| `ASSET:GATEWAY` | asset | Money held for us by Chapa and our bank |
| `REVENUE:COMMISSION` | revenue | Platform commission |
| `LIABILITY:WITHHOLDING_TAX` | liability | Tax withheld from payouts, owed to the tax authority |
| `LIABILITY:INSTRUCTOR_HELD:{id}` | liability | Earnings not yet withdrawable (refund window or session not completed) |
| `LIABILITY:INSTRUCTOR_AVAILABLE:{id}` | liability | Earnings the instructor can withdraw |
| `LIABILITY:PAYOUT_IN_FLIGHT:{id}` | liability | Payouts requested but not yet sent |

Entries (gross G, fee F stored on the transaction at checkout):

| Event | Postings |
|---|---|
| Payment settled | Dr GATEWAY G · Cr COMMISSION F · Cr INSTRUCTOR_HELD G−F |
| Earnings released | Dr INSTRUCTOR_HELD n · Cr INSTRUCTOR_AVAILABLE n |
| Refund R succeeded | Dr COMMISSION r_f · Dr INSTRUCTOR_HELD or AVAILABLE R−r_f · Cr GATEWAY R, with r_f = round(R·F/G) |
| Payout requested A (withholding W) | Dr INSTRUCTOR_AVAILABLE A · Cr PAYOUT_IN_FLIGHT A−W · Cr WITHHOLDING_TAX W |
| Payout paid | Dr PAYOUT_IN_FLIGHT A−W · Cr GATEWAY A−W |
| Payout failed or rejected | exact reverse of the request entry |

Idempotency keys: `sale:{txId}`, `release:{txId}`, `refund:{refundId}`, `payout:{id}:request|paid|reversed`. Posting twice with the same key returns the first entry.

### 3.3 When earnings become withdrawable (hold window)

* Course sales: `FINANCE_COURSE_HOLD_DAYS` after payment (default 7, the refund window).
* Bookings: when the booking is completed and the session monitor did not block it, plus `FINANCE_BOOKING_HOLD_HOURS` (default 24; 48 for a short session). A blocked booking releases only after an admin clears the flag.
* Help sessions: when the student confirms, or the 24 h auto-confirm runs.

`transactions.funds_release_at` holds the due time; a job every 15 minutes posts the release entries.

### 3.4 Payouts (P-02, P-09)

`requestPayout` runs in one DB transaction: `pg_advisory_xact_lock` on the instructor, available balance read from the ledger, amount checked, payout row created and request entry posted. Two parallel requests are serialised, so the second sees the reduced balance.

The destination is validated per method (Telebirr or CBE Birr phone number, bank name + account number), encrypted with AES-256-GCM using a key derived by HKDF from `ENCRYPTION_KEY`, and only a masked form (`telebirr ••••5678`) is returned. Admins read the full destination through an audited, MFA-gated endpoint. When a request uses a destination different from the instructor's previous payout, the instructor gets an email. Payout states: `pending → processing → paid`, or `failed` / `rejected` (which reverse the request entry). The unused `release_payout` job and its invalid `released` state are removed.

### 3.5 Refunds (P-04)

New `refunds` table (`pending → succeeded | failed`). Partial refunds are allowed up to the amount not yet refunded; the transaction becomes `partially_refunded` or `refunded`. On a full refund: course access is revoked (`course_purchases.access_revoked_at`; every access check now ignores revoked purchases), a booking is cancelled and its slot freed, a help session is cancelled. A credit note is issued for every succeeded refund. Instructor reject and student cancel of a paid booking now issue the refund they always promised; if Chapa refuses, the refund stays `failed` for an admin to retry and reconciliation lists it.

### 3.6 Coupons (P-05)

Course checkout accepts `couponCode`. `coupon_redemptions(coupon_id, user_id, transaction_id unique, discount, status reserved|redeemed|released)`. Reservation increments `used_count` with a conditional `UPDATE … WHERE used_count < max_uses`, so the limit holds under concurrency; a per-user limit (default 1) and an optional course scope are checked in the same transaction. Paid → redeemed; abandoned or failed → released and the count goes back down. A 100 % coupon enrols directly with a zero-amount transaction and a receipt. The discount reduces the price both parties share; commission is a percentage of what was actually paid.

### 3.7 Checkout idempotency and webhook (P-07, P-08)

* Optional `Idempotency-Key` header (8–128 characters). The same key for the same item returns the same checkout URL; a reused key for a different item returns `422 IDEMPOTENCY_KEY_REUSED`.
* Webhook: only `x-chapa-signature` = HMAC-SHA256 of the raw body is accepted. The constant "HMAC of the secret" form is gone. Every webhook is recorded in `payment_webhook_events` (hash of the body, outcome), and the payment is still re-verified with Chapa before anything is settled.
* Verify: Chapa's `tx_ref`, `currency` and `amount` must match. Under-payment fails the transaction; over-payment settles the expected amount and is reported by reconciliation.
* Settlement is one DB transaction: status flip, sale entry, receipt, coupon redemption, purchase/booking/session update. Emails go out after commit.

### 3.8 Reconciliation (P-08)

Daily at 02:00 Addis Ababa time, and on demand by an admin. A run records `reconciliation_runs` and one `reconciliation_items` row per problem:

1. Ledger sums to zero per currency.
2. Every settled transaction has exactly one sale entry with the same gross, and every sale entry points to a settled transaction.
3. Chapa re-verification of the window (default last 2 days, capped at 500 calls): a payment Chapa shows as successful but we hold as pending, abandoned or failed is settled automatically (a missed webhook) and reported; a settled payment that Chapa does not confirm, or with a different amount or currency, is reported.
4. Refunds still pending or failed after a day.
5. Instructors whose available balance is negative (refund after payout).

### 3.9 Help-session auto-confirm (P-06)

`help_sessions.helper_completed_at` is set when the helper reports completion. A job every 15 minutes completes sessions older than `HELP_SESSION_AUTO_CONFIRM_HOURS` (default 24) that the student neither confirmed nor disputed, and releases the helper's earnings. Disputed sessions wait for an admin.

### 3.10 Receipts and tax (P-10)

`document_sequences(series, year, next_value)` gives gapless numbers inside the same DB transaction as the payment (row lock). Receipts `AXM-R-2026-000001` and credit notes `AXM-CN-2026-000001` store a snapshot of seller, buyer, lines, currency and tax so they never change. Seller details come from `SELLER_LEGAL_NAME`, `SELLER_TIN`, `SELLER_ADDRESS`; when `SELLER_VAT_RATE_PERCENT` is set, prices are treated as VAT-inclusive and the receipt shows the VAT part. Payout withholding uses `PAYOUT_WITHHOLDING_PERCENT` (default 0). Owners of a payment can read their receipts at `GET /payments/receipts` and print them from `/receipts/[id]` on the web.

### 3.11 Typed statuses (Q-05)

`common/enums` gains `AWAITING_PAYMENT`, `ABANDONED`, `PARTIALLY_REFUNDED`, `HelpSessionStatus`, `HelpRequestStatus`, `HelpBidStatus`, `RefundStatus`, `RedemptionStatus`. The migration adds `CHECK` constraints on the status columns as `NOT VALID` (new and updated rows are checked immediately; old rows can be validated after a data review with `ALTER TABLE … VALIDATE CONSTRAINT`).

## 4. Data model changes (one migration)

New: `ledger_accounts`, `journal_entries`, `ledger_postings`, `refunds`, `coupon_redemptions`, `receipts`, `document_sequences`, `payment_webhook_events`, `reconciliation_runs`, `reconciliation_items`.

Changed: `transactions` (+ `instructor_id`, `list_price`, `discount_amount`, `refunded_amount`, `paid_at`, `provider_reference`, `checkout_url`, `idempotency_key`, `funds_release_at`, `funds_released_at`), `payouts` (+ `net_amount`, `withholding_amount`, `destination_encrypted`, `destination_masked`, `destination_fingerprint`, `reviewed_by`, `reviewed_at`, `failure_reason`, `updated_at`), `coupons` (+ `course_id`, `per_user_limit`), `course_purchases` (+ `access_revoked_at`), `help_sessions` (+ `helper_completed_at`).

**Existing data:** `npm run finance:backfill` (idempotent) posts sale, refund and payout entries for history, sets release times, and encrypts old plain-text payout destinations. Run it once after `migrate deploy`, before opening payouts.

**Rollback:** the migration only adds tables, nullable columns and `NOT VALID` checks. Rolling back the code leaves the new tables unused; the old code ignores them.

## 5. Tests

* Unit: money splitting and rounding, payout destination validation and masking, coupon discount maths, webhook signature (constant form rejected), Chapa verify checks.
* Integration against a migrated Postgres (`npm run test:int`, runs in the CI database job): unbalanced entry rejected; UPDATE/DELETE on ledger rejected; idempotent posting; settlement of a course payment with coupon and receipt; refund with credit note and access revoked; parallel payout requests cannot overdraw; failed payout reverses; release job; help-session auto-confirm; gapless numbering under concurrency; reconciliation finds a planted discrepancy.

## 6. New settings

| Name | Default | Purpose |
|---|---|---|
| `FINANCE_COURSE_HOLD_DAYS` | 7 | Days before a course sale becomes withdrawable |
| `FINANCE_BOOKING_HOLD_HOURS` | 24 | Hours after a completed booking |
| `HELP_SESSION_AUTO_CONFIRM_HOURS` | 24 | Auto-confirm delay |
| `PAYOUT_MIN_AMOUNT` | 100 | Smallest payout in ETB |
| `PAYOUT_WITHHOLDING_PERCENT` | 0 | Withholding on payouts |
| `SELLER_LEGAL_NAME`, `SELLER_TIN`, `SELLER_ADDRESS`, `SELLER_VAT_RATE_PERCENT` | empty | Printed on receipts |
| `RECONCILIATION_WINDOW_DAYS` | 2 | Days of payments re-verified each night |

## 7. Out of scope here

* Field-level encryption of Fayda/TIN/KYC data (phase 7). Payout destinations are done here because they are a fraud risk.
* Automatic payouts through Chapa transfers: payouts stay manual (admin marks them paid after sending).
* Multi-currency: everything stays ETB; the ledger already carries a currency per posting.

## 8. What was implemented

Branch `phase-3/money-integrity`, stacked on `phase-2/identity-access`.

**Backend**

* `finance/` module: ledger (append-only, balanced, idempotent), settlement, refunds with credit notes, coupons (reserve, redeem, release), payouts with encrypted destinations, receipts with gapless numbers per Addis Ababa year, daily reconciliation with Chapa, and one migration with typed status checks.
* Checkout takes an `Idempotency-Key` header and a coupon code. A repeated key returns the first checkout; the same key with a different body is refused. A 100% coupon enrols without going to Chapa.
* The Chapa webhook only accepts a valid HMAC of the body, then confirms the payment with Chapa's verify API and checks the reference, currency and amount before settling. Every webhook call is recorded with its outcome.
* Instructor money is held (courses 7 days, bookings 24 h after completion, 48 h for a short session) before it can be paid out. Earnings, balances and payouts are now read from the ledger.
* Booking reject or cancel releases the slot and refunds the learner. A help session counts as done 24 h after the helper marks it done, unless the learner disputes it (a job runs every 15 minutes).
* Refunded purchases lose access everywhere a lesson, quiz, certificate, review or progress is checked.
* Admin payout and refund actions go through the finance module, so they post to the ledger and are audited. Admin revenue subtracts refunds.
* `npm run finance:backfill` posts ledger entries for past sales, refunds and payouts and seals old plain-text payout details. It is a dry run unless `-- --apply` is given.
* Startup refuses out-of-range money settings.

**Web**

* Coupon field with the real discounted price on the course page. The made-up "before" price (price × 1.3) was removed.
* Receipt and credit-note page at `/receipts/[id]`, linked from the payment result.
* Instructor earnings show money still on hold. Payout destinations are shown masked.
* Checkout keeps one idempotency key per item and coupon for 25 minutes, so a double click or retry cannot charge twice.

**Other fixes found while doing this**

* The Chapa callback URL was missing `/api`, so Chapa's server-to-server confirmations never reached the API.
* Any enrolled learner could mark lessons complete on another learner's purchase by passing its id.
* The help-session screen promised "escrow", which the platform did not provide; it now says what really happens.

**Tests**

* 31 unit tests for money arithmetic, Chapa verification, the webhook signature, coupons, receipts and encryption.
* 10 database tests (run in CI against the migrated database): settle once under concurrent webhooks, idempotency, partial and full refunds, re-buying after a refund, hold release, concurrent payouts, a single-use coupon race, ledger guards, backfill and reconciliation.

## 9. Owner actions

* Decide the refund policy and hold window (default 7 days) and publish it in the terms.
* Provide seller legal name, TIN, address and VAT status; register for VAT invoices with ERCA if required.
* Decide whether to withhold tax from instructor payouts and at what rate.
* Ask Chapa to enable the refund API on the merchant account if it is not.
* Set `ENCRYPTION_KEY` (64 hex characters) and `CHAPA_WEBHOOK_SECRET` (the secret set in the Chapa dashboard) before deploying. Keep a safe copy of the encryption key: payout details cannot be read without it.
* Set `SELLER_LEGAL_NAME`, `SELLER_TIN`, `SELLER_ADDRESS` and `SELLER_VAT_RATE_PERCENT` so receipts carry the right details.
* After deploying: run `npm run finance:backfill`, read its report, then run `npm run finance:backfill -- --apply` once, and check the first reconciliation report.
