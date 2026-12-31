-- Dispute reasons, both sides' accounts and evidence files for help sessions (platform checklist part 25)
-- AlterTable
ALTER TABLE "help_sessions" ADD COLUMN     "dispute_reason" VARCHAR(2000),
ADD COLUMN     "disputed_at" TIMESTAMPTZ,
ADD COLUMN     "helper_response" VARCHAR(2000),
ADD COLUMN     "resolution_note" VARCHAR(1000),
ADD COLUMN     "resolved_at" TIMESTAMPTZ;

-- CreateTable
CREATE TABLE "help_dispute_evidence" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "uploaded_by" UUID NOT NULL,
    "storage_key" VARCHAR(300) NOT NULL,
    "filename" VARCHAR(200) NOT NULL,
    "content_type" VARCHAR(60) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "note" VARCHAR(500),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "help_dispute_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "help_dispute_evidence_session_id_idx" ON "help_dispute_evidence"("session_id");

-- AddForeignKey
ALTER TABLE "help_dispute_evidence" ADD CONSTRAINT "help_dispute_evidence_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "help_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

