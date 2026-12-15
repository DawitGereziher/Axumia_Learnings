-- Phase 2: identity and access (docs/phases/PHASE_2.md)
--
-- Keeps existing data:
--   * refresh, password-reset and email-verification secrets are hashed in place, so people who are
--     signed in stay signed in (their next refresh returns tokens in the new format);
--   * every existing refresh token becomes its own session family;
--   * emails are lower-cased where that causes no clash, so sign-in is case-insensitive.
-- Rollback: restore the pre-migration backup. The hashing cannot be undone, by design.

-- ── users ────────────────────────────────────────────────────────────────────
ALTER TABLE "users"
    ADD COLUMN "status"              VARCHAR(20) NOT NULL DEFAULT 'active',
    ADD COLUMN "token_version"       INTEGER     NOT NULL DEFAULT 0,
    ADD COLUMN "failed_login_count"  INTEGER     NOT NULL DEFAULT 0,
    ADD COLUMN "locked_until"        TIMESTAMPTZ,
    ADD COLUMN "last_login_at"       TIMESTAMPTZ,
    ADD COLUMN "password_changed_at" TIMESTAMPTZ;

ALTER TABLE "users"
    ADD CONSTRAINT "users_status_check" CHECK ("status" IN ('active', 'suspended', 'deleted'));

UPDATE "users" u
   SET "email" = lower(u."email")
 WHERE u."email" <> lower(u."email")
   AND NOT EXISTS (SELECT 1 FROM "users" o WHERE o."id" <> u."id" AND lower(o."email") = lower(u."email"));

-- ── refresh_tokens ───────────────────────────────────────────────────────────
DROP INDEX "refresh_tokens_token_key";

ALTER TABLE "refresh_tokens"
    ADD COLUMN "token_hash"         VARCHAR(64),
    ADD COLUMN "family_id"          UUID,
    ADD COLUMN "parent_id"          UUID,
    ADD COLUMN "session_expires_at" TIMESTAMPTZ,
    ADD COLUMN "used_at"            TIMESTAMPTZ,
    ADD COLUMN "revoked_at"         TIMESTAMPTZ,
    ADD COLUMN "revoked_reason"     VARCHAR(50),
    ADD COLUMN "amr"                TEXT[] DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "user_agent"         VARCHAR(512),
    ADD COLUMN "ip"                 VARCHAR(64),
    ADD COLUMN "last_used_at"       TIMESTAMPTZ;

UPDATE "refresh_tokens"
   SET "token_hash"         = encode(sha256(convert_to("token", 'UTF8')), 'hex'),
       "family_id"          = gen_random_uuid(),
       "session_expires_at" = GREATEST("expires_at", "created_at" + INTERVAL '90 days'),
       "amr"                = ARRAY['pwd']::TEXT[];

ALTER TABLE "refresh_tokens"
    ALTER COLUMN "token_hash"         SET NOT NULL,
    ALTER COLUMN "family_id"          SET NOT NULL,
    ALTER COLUMN "session_expires_at" SET NOT NULL,
    DROP COLUMN "token";

CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");
CREATE INDEX "refresh_tokens_family_id_idx" ON "refresh_tokens"("family_id");
CREATE INDEX "refresh_tokens_user_id_idx" ON "refresh_tokens"("user_id");

-- ── password_reset_tokens ────────────────────────────────────────────────────
DROP INDEX "password_reset_tokens_token_key";
ALTER TABLE "password_reset_tokens" ADD COLUMN "token_hash" VARCHAR(64);
UPDATE "password_reset_tokens" SET "token_hash" = encode(sha256(convert_to("token", 'UTF8')), 'hex');
ALTER TABLE "password_reset_tokens"
    ALTER COLUMN "token_hash" SET NOT NULL,
    DROP COLUMN "token";
CREATE UNIQUE INDEX "password_reset_tokens_token_hash_key" ON "password_reset_tokens"("token_hash");

-- ── email_verifications ──────────────────────────────────────────────────────
ALTER TABLE "email_verifications"
    ADD COLUMN "code_hash" VARCHAR(64),
    ADD COLUMN "attempts"  INTEGER NOT NULL DEFAULT 0;
UPDATE "email_verifications"
   SET "code_hash" = encode(sha256(convert_to("user_id"::text || ':' || trim("code"), 'UTF8')), 'hex');
ALTER TABLE "email_verifications"
    ALTER COLUMN "code_hash" SET NOT NULL,
    DROP COLUMN "code";
CREATE INDEX "email_verifications_user_id_idx" ON "email_verifications"("user_id");

-- ── two-step verification ────────────────────────────────────────────────────
CREATE TABLE "user_mfa_factors" (
    "user_id"        UUID        NOT NULL,
    "type"           VARCHAR(20) NOT NULL DEFAULT 'totp',
    "secret_enc"     TEXT        NOT NULL,
    "confirmed_at"   TIMESTAMPTZ,
    "last_used_step" BIGINT,
    "created_at"     TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at"     TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_mfa_factors_pkey" PRIMARY KEY ("user_id")
);
ALTER TABLE "user_mfa_factors" ADD CONSTRAINT "user_mfa_factors_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "mfa_recovery_codes" (
    "id"         UUID        NOT NULL,
    "user_id"    UUID        NOT NULL,
    "code_hash"  VARCHAR(64) NOT NULL,
    "used_at"    TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "mfa_recovery_codes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "mfa_recovery_codes_user_id_idx" ON "mfa_recovery_codes"("user_id");
ALTER TABLE "mfa_recovery_codes" ADD CONSTRAINT "mfa_recovery_codes_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ── audit_logs (append-only) ─────────────────────────────────────────────────
CREATE TABLE "audit_logs" (
    "id"          UUID         NOT NULL DEFAULT gen_random_uuid(),
    "occurred_at" TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor_id"    UUID,
    "actor_role"  VARCHAR(20),
    "action"      VARCHAR(100) NOT NULL,
    "target_type" VARCHAR(50),
    "target_id"   VARCHAR(100),
    "outcome"     VARCHAR(20)  NOT NULL DEFAULT 'success',
    "metadata"    JSONB,
    "ip"          VARCHAR(64),
    "user_agent"  VARCHAR(512),
    "request_id"  VARCHAR(100),
    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "audit_logs_occurred_at_idx" ON "audit_logs"("occurred_at");
CREATE INDEX "audit_logs_actor_id_occurred_at_idx" ON "audit_logs"("actor_id", "occurred_at");
CREATE INDEX "audit_logs_target_type_target_id_idx" ON "audit_logs"("target_type", "target_id");
CREATE INDEX "audit_logs_action_occurred_at_idx" ON "audit_logs"("action", "occurred_at");

CREATE FUNCTION "audit_logs_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs is append-only (% is not allowed)', TG_OP USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER "audit_logs_no_update_or_delete"
    BEFORE UPDATE OR DELETE ON "audit_logs"
    FOR EACH ROW EXECUTE FUNCTION "audit_logs_append_only"();

CREATE TRIGGER "audit_logs_no_truncate"
    BEFORE TRUNCATE ON "audit_logs"
    FOR EACH STATEMENT EXECUTE FUNCTION "audit_logs_append_only"();
