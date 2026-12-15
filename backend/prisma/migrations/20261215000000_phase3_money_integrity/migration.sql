-- AlterTable
ALTER TABLE "coupons" ADD COLUMN     "course_id" UUID,
ADD COLUMN     "per_user_limit" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "course_purchases" ADD COLUMN     "access_revoked_at" TIMESTAMPTZ;

-- AlterTable
ALTER TABLE "help_sessions" ADD COLUMN     "helper_completed_at" TIMESTAMPTZ;

-- AlterTable
ALTER TABLE "payouts" ADD COLUMN     "destination_encrypted" TEXT,
ADD COLUMN     "destination_fingerprint" TEXT,
ADD COLUMN     "destination_masked" TEXT,
ADD COLUMN     "failure_reason" TEXT,
ADD COLUMN     "net_amount" DECIMAL(10,2),
ADD COLUMN     "reviewed_at" TIMESTAMPTZ,
ADD COLUMN     "reviewed_by" UUID,
ADD COLUMN     "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "withholding_amount" DECIMAL(10,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "transactions" ADD COLUMN     "checkout_url" TEXT,
ADD COLUMN     "discount_amount" DECIMAL(10,2) NOT NULL DEFAULT 0,
ADD COLUMN     "funds_release_at" TIMESTAMPTZ,
ADD COLUMN     "funds_released_at" TIMESTAMPTZ,
ADD COLUMN     "idempotency_key" TEXT,
ADD COLUMN     "instructor_id" UUID,
ADD COLUMN     "list_price" DECIMAL(10,2),
ADD COLUMN     "paid_at" TIMESTAMPTZ,
ADD COLUMN     "provider_reference" TEXT,
ADD COLUMN     "refunded_amount" DECIMAL(10,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "coupon_redemptions" (
    "id" UUID NOT NULL,
    "coupon_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "transaction_id" UUID NOT NULL,
    "discount_amount" DECIMAL(10,2) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'reserved',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coupon_redemptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_accounts" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "instructor_id" UUID,
    "currency" TEXT NOT NULL DEFAULT 'ETB',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_entries" (
    "id" UUID NOT NULL,
    "entry_number" BIGSERIAL NOT NULL,
    "kind" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "transaction_id" UUID,
    "refund_id" UUID,
    "payout_id" UUID,
    "instructor_id" UUID,
    "created_by" UUID,
    "occurred_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "journal_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_postings" (
    "id" UUID NOT NULL,
    "entry_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'ETB',

    CONSTRAINT "ledger_postings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL,
    "transaction_id" UUID NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'ETB',
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "provider_reference" TEXT,
    "failure_reason" TEXT,
    "requested_by" UUID,
    "idempotency_key" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_sequences" (
    "series" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "next_value" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "document_sequences_pkey" PRIMARY KEY ("series","year")
);

-- CreateTable
CREATE TABLE "receipts" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "transaction_id" UUID NOT NULL,
    "refund_id" UUID,
    "user_id" UUID NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'ETB',
    "total" DECIMAL(10,2) NOT NULL,
    "tax_total" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "lines" JSONB NOT NULL,
    "seller" JSONB NOT NULL,
    "buyer" JSONB NOT NULL,
    "issued_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_webhook_events" (
    "id" UUID NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'chapa',
    "tx_ref" TEXT,
    "event_type" TEXT,
    "signature_valid" BOOLEAN NOT NULL,
    "outcome" TEXT NOT NULL,
    "payload_sha256" TEXT NOT NULL,
    "received_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reconciliation_runs" (
    "id" UUID NOT NULL,
    "trigger" TEXT NOT NULL,
    "window_start" TIMESTAMPTZ NOT NULL,
    "window_end" TIMESTAMPTZ NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "summary" JSONB,
    "started_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ,
    "error" TEXT,

    CONSTRAINT "reconciliation_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reconciliation_items" (
    "id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "check" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "transaction_id" UUID,
    "instructor_id" UUID,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reconciliation_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "coupon_redemptions_transaction_id_key" ON "coupon_redemptions"("transaction_id");

-- CreateIndex
CREATE INDEX "coupon_redemptions_coupon_id_user_id_status_idx" ON "coupon_redemptions"("coupon_id", "user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_accounts_code_key" ON "ledger_accounts"("code");

-- CreateIndex
CREATE INDEX "ledger_accounts_instructor_id_idx" ON "ledger_accounts"("instructor_id");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_entry_number_key" ON "journal_entries"("entry_number");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_idempotency_key_key" ON "journal_entries"("idempotency_key");

-- CreateIndex
CREATE INDEX "journal_entries_transaction_id_idx" ON "journal_entries"("transaction_id");

-- CreateIndex
CREATE INDEX "journal_entries_instructor_id_occurred_at_idx" ON "journal_entries"("instructor_id", "occurred_at");

-- CreateIndex
CREATE INDEX "journal_entries_kind_occurred_at_idx" ON "journal_entries"("kind", "occurred_at");

-- CreateIndex
CREATE INDEX "ledger_postings_account_id_idx" ON "ledger_postings"("account_id");

-- CreateIndex
CREATE INDEX "ledger_postings_entry_id_idx" ON "ledger_postings"("entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_idempotency_key_key" ON "refunds"("idempotency_key");

-- CreateIndex
CREATE INDEX "refunds_transaction_id_idx" ON "refunds"("transaction_id");

-- CreateIndex
CREATE INDEX "refunds_status_created_at_idx" ON "refunds"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "receipts_number_key" ON "receipts"("number");

-- CreateIndex
CREATE UNIQUE INDEX "receipts_refund_id_key" ON "receipts"("refund_id");

-- CreateIndex
CREATE INDEX "receipts_user_id_issued_at_idx" ON "receipts"("user_id", "issued_at");

-- CreateIndex
CREATE INDEX "receipts_transaction_id_idx" ON "receipts"("transaction_id");

-- CreateIndex
CREATE INDEX "payment_webhook_events_tx_ref_idx" ON "payment_webhook_events"("tx_ref");

-- CreateIndex
CREATE INDEX "payment_webhook_events_received_at_idx" ON "payment_webhook_events"("received_at");

-- CreateIndex
CREATE INDEX "reconciliation_runs_started_at_idx" ON "reconciliation_runs"("started_at");

-- CreateIndex
CREATE INDEX "reconciliation_items_run_id_idx" ON "reconciliation_items"("run_id");

-- CreateIndex
CREATE INDEX "help_sessions_status_helper_completed_at_idx" ON "help_sessions"("status", "helper_completed_at");

-- CreateIndex
CREATE INDEX "payouts_instructor_id_created_at_idx" ON "payouts"("instructor_id", "created_at");

-- CreateIndex
CREATE INDEX "payouts_status_idx" ON "payouts"("status");

-- CreateIndex
CREATE INDEX "transactions_status_created_at_idx" ON "transactions"("status", "created_at");

-- CreateIndex
CREATE INDEX "transactions_funds_release_at_idx" ON "transactions"("funds_release_at");

-- CreateIndex
CREATE INDEX "transactions_instructor_id_idx" ON "transactions"("instructor_id");

-- CreateIndex
CREATE UNIQUE INDEX "transactions_user_id_idempotency_key_key" ON "transactions"("user_id", "idempotency_key");

-- AddForeignKey
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_postings" ADD CONSTRAINT "ledger_postings_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_postings" ADD CONSTRAINT "ledger_postings_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "ledger_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_refund_id_fkey" FOREIGN KEY ("refund_id") REFERENCES "refunds"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reconciliation_items" ADD CONSTRAINT "reconciliation_items_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "reconciliation_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ─────────────────────────────────────────────────────────────────────────────
-- Hand-written: ledger integrity, immutability and status checks.
-- Prisma does not model triggers or CHECK constraints; db:drift ignores them.
-- ─────────────────────────────────────────────────────────────────────────────

-- Ledger shape
ALTER TABLE "ledger_accounts" ADD CONSTRAINT "ledger_accounts_type_check"
    CHECK ("type" IN ('asset', 'liability', 'revenue', 'expense'));
ALTER TABLE "ledger_postings" ADD CONSTRAINT "ledger_postings_amount_nonzero"
    CHECK ("amount_minor" <> 0);
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_kind_check"
    CHECK ("kind" IN ('sale', 'release', 'refund', 'payout_request', 'payout_paid', 'payout_reversal', 'adjustment'));

-- Ledger, receipts and sequences of issued documents are append-only.
CREATE FUNCTION "finance_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '% is append-only (% is not allowed)', TG_TABLE_NAME, TG_OP USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER "ledger_accounts_no_update_or_delete" BEFORE UPDATE OR DELETE ON "ledger_accounts"
    FOR EACH ROW EXECUTE FUNCTION "finance_append_only"();
CREATE TRIGGER "ledger_accounts_no_truncate" BEFORE TRUNCATE ON "ledger_accounts"
    FOR EACH STATEMENT EXECUTE FUNCTION "finance_append_only"();
CREATE TRIGGER "journal_entries_no_update_or_delete" BEFORE UPDATE OR DELETE ON "journal_entries"
    FOR EACH ROW EXECUTE FUNCTION "finance_append_only"();
CREATE TRIGGER "journal_entries_no_truncate" BEFORE TRUNCATE ON "journal_entries"
    FOR EACH STATEMENT EXECUTE FUNCTION "finance_append_only"();
CREATE TRIGGER "ledger_postings_no_update_or_delete" BEFORE UPDATE OR DELETE ON "ledger_postings"
    FOR EACH ROW EXECUTE FUNCTION "finance_append_only"();
CREATE TRIGGER "ledger_postings_no_truncate" BEFORE TRUNCATE ON "ledger_postings"
    FOR EACH STATEMENT EXECUTE FUNCTION "finance_append_only"();
CREATE TRIGGER "receipts_no_update_or_delete" BEFORE UPDATE OR DELETE ON "receipts"
    FOR EACH ROW EXECUTE FUNCTION "finance_append_only"();
CREATE TRIGGER "receipts_no_truncate" BEFORE TRUNCATE ON "receipts"
    FOR EACH STATEMENT EXECUTE FUNCTION "finance_append_only"();

-- Every journal entry must balance (sum of postings = 0 per currency) when its transaction commits.
CREATE FUNCTION "journal_entry_must_balance"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    unbalanced RECORD;
BEGIN
    SELECT "currency", SUM("amount_minor") AS total INTO unbalanced
    FROM "ledger_postings"
    WHERE "entry_id" = NEW."entry_id"
    GROUP BY "currency"
    HAVING SUM("amount_minor") <> 0
    LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'journal entry % does not balance in % (off by %)', NEW."entry_id", unbalanced."currency", unbalanced.total
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "ledger_postings_balanced"
    AFTER INSERT ON "ledger_postings"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION "journal_entry_must_balance"();

-- Money columns
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_status_check"
    CHECK ("status" IN ('pending', 'succeeded', 'failed'));
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_status_check"
    CHECK ("status" IN ('reserved', 'redeemed', 'released'));
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_kind_check"
    CHECK ("kind" IN ('receipt', 'credit_note'));

-- Existing tables: NOT VALID checks apply to every new or updated row at once.
-- After reviewing old data, run ALTER TABLE ... VALIDATE CONSTRAINT ... to cover old rows too.
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_status_check"
    CHECK ("status" IN ('pending', 'paid', 'failed', 'abandoned', 'partially_refunded', 'refunded')) NOT VALID;
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_amounts_check"
    CHECK ("amount" >= 0 AND "platform_fee" >= 0 AND "platform_fee" <= "amount"
           AND "refunded_amount" >= 0 AND "refunded_amount" <= "amount") NOT VALID;
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_status_check"
    CHECK ("status" IN ('awaiting_payment', 'pending', 'confirmed', 'completed', 'cancelled', 'no_show')) NOT VALID;
ALTER TABLE "help_sessions" ADD CONSTRAINT "help_sessions_status_check"
    CHECK ("status" IN ('awaiting_payment', 'scheduled', 'in_progress', 'helper_completed', 'completed', 'disputed', 'cancelled')) NOT VALID;
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_status_check"
    CHECK ("status" IN ('pending', 'processing', 'paid', 'failed', 'rejected')) NOT VALID;
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_amount_positive" CHECK ("amount" > 0) NOT VALID;
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_usage_check"
    CHECK ("used_count" >= 0 AND "per_user_limit" >= 1) NOT VALID;

-- The old 'released' payout state was never part of the money flow; nothing dispatched it.
UPDATE "payouts" SET "status" = 'processing' WHERE "status" = 'released';
