-- CreateTable
CREATE TABLE "exam_blueprints" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "title_am" VARCHAR(200),
    "stream" VARCHAR(10) NOT NULL,
    "subject" VARCHAR(60) NOT NULL,
    "grade" INTEGER NOT NULL DEFAULT 12,
    "duration_min" INTEGER NOT NULL,
    "question_count" INTEGER NOT NULL,
    "sections" JSONB NOT NULL DEFAULT '[]',
    "pass_percent" INTEGER NOT NULL DEFAULT 50,
    "status" VARCHAR(20) NOT NULL DEFAULT 'draft',
    "format_note" VARCHAR(300),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "exam_blueprints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exam_attempts" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "blueprint_id" UUID NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'in_progress',
    "started_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deadline_at" TIMESTAMPTZ NOT NULL,
    "submitted_at" TIMESTAMPTZ,
    "question_ids" UUID[],
    "answers" JSONB NOT NULL DEFAULT '{}',
    "correct" INTEGER,
    "total" INTEGER,
    "percent" DOUBLE PRECISION,
    "by_skill" JSONB,

    CONSTRAINT "exam_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "exam_blueprints_slug_key" ON "exam_blueprints"("slug");

-- CreateIndex
CREATE INDEX "exam_blueprints_status_stream_idx" ON "exam_blueprints"("status", "stream");

-- CreateIndex
CREATE INDEX "exam_attempts_user_id_started_at_idx" ON "exam_attempts"("user_id", "started_at");

-- CreateIndex
CREATE INDEX "exam_attempts_blueprint_id_status_idx" ON "exam_attempts"("blueprint_id", "status");

-- AddForeignKey
ALTER TABLE "exam_attempts" ADD CONSTRAINT "exam_attempts_blueprint_id_fkey" FOREIGN KEY ("blueprint_id") REFERENCES "exam_blueprints"("id") ON DELETE CASCADE ON UPDATE CASCADE;

