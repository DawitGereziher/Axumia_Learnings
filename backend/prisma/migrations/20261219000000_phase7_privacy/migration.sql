-- AlterTable
ALTER TABLE "users" ADD COLUMN     "age_status" VARCHAR(20) NOT NULL DEFAULT 'unknown',
ADD COLUMN     "birth_date" DATE,
ADD COLUMN     "deleted_at" TIMESTAMPTZ,
ADD COLUMN     "deletion_requested_at" TIMESTAMPTZ,
ADD COLUMN     "deletion_scheduled_for" TIMESTAMPTZ;

-- CreateTable
CREATE TABLE "instructor_kyc" (
    "profile_id" UUID NOT NULL,
    "data_encrypted" TEXT NOT NULL,
    "fayda_masked" VARCHAR(32),
    "fayda_fingerprint" VARCHAR(64),
    "tin_masked" VARCHAR(32),
    "tin_fingerprint" VARCHAR(64),
    "doc_count" INTEGER NOT NULL DEFAULT 0,
    "submitted_at" TIMESTAMPTZ NOT NULL,
    "purge_after" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "instructor_kyc_pkey" PRIMARY KEY ("profile_id")
);

-- CreateTable
CREATE TABLE "consent_records" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "purpose" VARCHAR(40) NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "version" VARCHAR(40),
    "source" VARCHAR(20) NOT NULL,
    "ip" VARCHAR(64),
    "user_agent" VARCHAR(512),
    "recorded_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consent_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guardian_consents" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "guardian_email_encrypted" TEXT NOT NULL,
    "guardian_email_masked" VARCHAR(80) NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "expires_at" TIMESTAMPTZ NOT NULL,
    "decided_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guardian_consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "privacy_requests" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" VARCHAR(30) NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "code_hash" VARCHAR(64),
    "code_attempts" INTEGER NOT NULL DEFAULT 0,
    "code_expires_at" TIMESTAMPTZ,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ,

    CONSTRAINT "privacy_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "instructor_kyc_fayda_fingerprint_idx" ON "instructor_kyc"("fayda_fingerprint");

-- CreateIndex
CREATE INDEX "instructor_kyc_tin_fingerprint_idx" ON "instructor_kyc"("tin_fingerprint");

-- CreateIndex
CREATE INDEX "instructor_kyc_purge_after_idx" ON "instructor_kyc"("purge_after");

-- CreateIndex
CREATE INDEX "consent_records_user_id_purpose_recorded_at_idx" ON "consent_records"("user_id", "purpose", "recorded_at");

-- CreateIndex
CREATE UNIQUE INDEX "guardian_consents_token_hash_key" ON "guardian_consents"("token_hash");

-- CreateIndex
CREATE INDEX "guardian_consents_user_id_created_at_idx" ON "guardian_consents"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "guardian_consents_status_expires_at_idx" ON "guardian_consents"("status", "expires_at");

-- CreateIndex
CREATE INDEX "privacy_requests_user_id_kind_created_at_idx" ON "privacy_requests"("user_id", "kind", "created_at");

-- CreateIndex
CREATE INDEX "privacy_requests_status_code_expires_at_idx" ON "privacy_requests"("status", "code_expires_at");

-- CreateIndex
CREATE INDEX "users_deletion_scheduled_for_idx" ON "users"("deletion_scheduled_for");

-- AddForeignKey
ALTER TABLE "instructor_kyc" ADD CONSTRAINT "instructor_kyc_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "instructor_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardian_consents" ADD CONSTRAINT "guardian_consents_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "privacy_requests" ADD CONSTRAINT "privacy_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- consent_records is append-only. Two exceptions: erasure may clear ip and user_agent, and rows
-- go with their user when a users row is deleted outright (cascade).
CREATE FUNCTION "consent_records_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE'
       AND NEW.id = OLD.id AND NEW.user_id = OLD.user_id AND NEW.purpose = OLD.purpose
       AND NEW.granted = OLD.granted AND NEW.version IS NOT DISTINCT FROM OLD.version
       AND NEW.source = OLD.source AND NEW.recorded_at = OLD.recorded_at
       AND NEW.ip IS NULL AND NEW.user_agent IS NULL THEN
        RETURN NEW;
    END IF;
    IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM "users" WHERE "id" = OLD.user_id) THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION 'consent_records is append-only (% is not allowed)', TG_OP USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER "consent_records_no_update_or_delete"
    BEFORE UPDATE OR DELETE ON "consent_records"
    FOR EACH ROW EXECUTE FUNCTION "consent_records_append_only"();

CREATE TRIGGER "consent_records_no_truncate"
    BEFORE TRUNCATE ON "consent_records"
    FOR EACH STATEMENT EXECUTE FUNCTION "consent_records_append_only"();
