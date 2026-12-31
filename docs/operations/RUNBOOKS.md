# Runbooks

What to do, in order, when something goes wrong in production. Each one starts with how bad it is and the first thing to check. Alerts and their first checks are in [OBSERVABILITY.md](OBSERVABILITY.md). A personal-data breach follows [BREACH_RESPONSE.md](BREACH_RESPONSE.md).

## How bad is it?

| Level | Means | Who and how fast |
|---|---|---|
| **1** | Nobody can sign in, pay or learn; money may be going to the wrong place; data may have leaked | On call now, by phone. Tell the owner within 30 minutes |
| **2** | One important part is broken (payments, video, bookings) or very slow | On call within the hour |
| **3** | Something smaller is broken and there is a way around it | Next working day |

Write down what you see and what you do, with times, from the first minute. The notes become the review afterwards.

## Incident: the site or API is down

1. `kubectl get pods -n ethiolearn` and `kubectl describe pod <name>`: crash loops, failing readiness, out of memory.
2. `curl https://<api>/health/ready`: it reports the database and Redis separately.
3. A release just went out? Roll back: `kubectl rollout undo deployment/<name> -n ethiolearn`. If the release had a migration, read the rollback section of [DATABASE_MIGRATIONS.md](DATABASE_MIGRATIONS.md) first, because the older image may not run on the newer schema.
4. Database down or full: the provider's console (failover, storage). Redis down: queues pause and sign-in codes stop, but no records are lost.
5. Put a short note on the status page or social accounts if it lasts more than 15 minutes.

## Incident: errors or slowness

1. Error tracking: the newest error and the request IDs behind it. Search the logs for the `requestId`.
2. One route slow? The database's slow-query view, and recent changes to that route.
3. A queue backing up? Check that the workers are running (`APP_ROLE`), and look at the failing job's error in the logs (`context: "Queue"`).

## Payments

The ledger is the record of money. **Never edit ledger rows or balances by hand.** Every fix goes through a route that writes a new entry.

| Situation | What to do |
|---|---|
| A learner paid but has no access | `GET /api/payments/verify/:tx_ref` as that learner checks with Chapa again and grants access if Chapa says paid. If Chapa says not paid, tell the learner to check with their bank; nothing was charged on our side. |
| Webhooks failing (`AxumiaWebhookSignatureFailures`) | `CHAPA_WEBHOOK_SECRET` must match the Chapa dashboard. Payments still complete, because each one is checked with Chapa when the learner returns. |
| Wrong amount or reference (`AxumiaPaymentMismatch`) | Level 1. Don't grant access by hand. Find the transaction in Admin → Finance, compare with the Chapa dashboard, and treat it as possible fraud until explained. |
| Daily reconciliation shows a difference | Admin → Finance → Reconciliation lists each mismatch. Most are Chapa settling a day later; run it again with `POST /api/admin/finance/reconciliation` the next day. A difference that stays needs Chapa's settlement report. |
| A refund is needed | Admin → Finance → the transaction → Refund (`POST /api/admin/finance/transactions/:id/refunds`). Access ends, and the ledger reverses the instructor's share. A failed refund retries with `POST /api/admin/finance/refunds/:id/retry`. |
| Abandoned checkouts piling up | `POST /api/payments/admin/cleanup-abandoned` closes checkouts that never completed. |

## Payouts

| Situation | What to do |
|---|---|
| A payout failed at the bank or mobile money provider | Reject it in Admin → Payouts with the reason. The money goes back to the instructor's available balance through the ledger. |
| An instructor says they didn't add a destination | Level 1: their account may be taken over. Reject pending payouts and suspend the account in Admin → Users, which signs them out everywhere. Once they have reset their password and set up two-step sign-in again, restore the account. |
| Someone emails new bank details for an instructor | Never change a destination by email. Only the instructor can, signed in, with the emailed code. |

## Restoring the database

The steps, targets (lose at most 5 minutes, back within 1 hour) and the quarterly drill are in [DEPLOYMENT.md](DEPLOYMENT.md#database-production-setup-backups-and-restore). In an incident:

1. Decide the moment to go back to: just before the bad change. Note it in UTC.
2. Restore to a **new** database with the provider's point-in-time restore. Never restore over the live one.
3. Point a staging API at it and check: `npx prisma migrate status`, the newest `transactions.created_at`, and the trial balance (`GET /api/admin/finance/ledger/trial-balance`), which must total zero.
4. Switch `DATABASE_URL` in the production secret to the restored database and restart the pods.
5. Payments made in the gap: compare the Chapa dashboard for that window with `transactions`, and check each missing one again with `GET /api/payments/verify/:tx_ref`.

## Afterwards

Within a week, write a short review: what happened, the timeline, what helped, what didn't, and the changes that stop it happening again. No blame. File each change as an issue.
