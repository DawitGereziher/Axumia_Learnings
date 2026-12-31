-- AlterTable
ALTER TABLE "exam_attempts" ADD COLUMN     "supervision_id" UUID;

-- CreateTable
CREATE TABLE "badges" (
    "id" UUID NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "skill_id" UUID,
    "blueprint_id" UUID,
    "exam_attempt_id" UUID,
    "title" VARCHAR(200) NOT NULL,
    "description" VARCHAR(1000) NOT NULL,
    "score_percent" DOUBLE PRECISION,
    "supervised_by" VARCHAR(120),
    "recipient_name" VARCHAR(200) NOT NULL,
    "credential_id" UUID NOT NULL,
    "credential_jwt" TEXT NOT NULL,
    "issued_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ,
    "revocation_reason" VARCHAR(300),

    CONSTRAINT "badges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "skills_profiles" (
    "user_id" UUID NOT NULL,
    "handle" VARCHAR(40) NOT NULL,
    "is_public" BOOLEAN NOT NULL DEFAULT false,
    "headline" VARCHAR(160),
    "show_exam_scores" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "skills_profiles_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "exam_supervisions" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "blueprint_id" UUID NOT NULL,
    "code" VARCHAR(12) NOT NULL,
    "opens_at" TIMESTAMPTZ NOT NULL,
    "closes_at" TIMESTAMPTZ NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exam_supervisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_postings" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "description" VARCHAR(6000) NOT NULL,
    "location" VARCHAR(120),
    "employment_type" VARCHAR(16) NOT NULL,
    "skill_ids" UUID[],
    "status" VARCHAR(8) NOT NULL DEFAULT 'open',
    "closes_on" DATE,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "job_postings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_applications" (
    "id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "message" VARCHAR(2000),
    "shared" JSONB NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'submitted',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "job_applications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "badges_number_key" ON "badges"("number");

-- CreateIndex
CREATE UNIQUE INDEX "badges_credential_id_key" ON "badges"("credential_id");

-- CreateIndex
CREATE INDEX "badges_user_id_idx" ON "badges"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "badges_user_id_kind_skill_id_key" ON "badges"("user_id", "kind", "skill_id");

-- CreateIndex
CREATE UNIQUE INDEX "badges_user_id_kind_blueprint_id_key" ON "badges"("user_id", "kind", "blueprint_id");

-- CreateIndex
CREATE UNIQUE INDEX "skills_profiles_handle_key" ON "skills_profiles"("handle");

-- CreateIndex
CREATE UNIQUE INDEX "exam_supervisions_code_key" ON "exam_supervisions"("code");

-- CreateIndex
CREATE INDEX "exam_supervisions_org_id_idx" ON "exam_supervisions"("org_id");

-- CreateIndex
CREATE INDEX "job_postings_status_created_at_idx" ON "job_postings"("status", "created_at");

-- CreateIndex
CREATE INDEX "job_postings_org_id_idx" ON "job_postings"("org_id");

-- CreateIndex
CREATE INDEX "job_applications_user_id_idx" ON "job_applications"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "job_applications_job_id_user_id_key" ON "job_applications"("job_id", "user_id");

-- AddForeignKey
ALTER TABLE "job_applications" ADD CONSTRAINT "job_applications_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "job_postings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

