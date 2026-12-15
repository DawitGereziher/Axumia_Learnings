-- Phase 4: learning and assessment integrity (see docs/phases/PHASE_4.md)

-- AlterTable
ALTER TABLE "certificates" ADD COLUMN     "course_title" TEXT,
ADD COLUMN     "course_version" INTEGER,
ADD COLUMN     "credential_id" UUID,
ADD COLUMN     "credential_jwt" TEXT,
ADD COLUMN     "recipient_name" TEXT,
ADD COLUMN     "revocation_reason" TEXT,
ADD COLUMN     "revoked_at" TIMESTAMPTZ,
ADD COLUMN     "revoked_by" UUID;

-- AlterTable
ALTER TABLE "course_purchases" ADD COLUMN     "course_version" INTEGER;

-- AlterTable
ALTER TABLE "lesson_progress" ADD COLUMN     "rejected_seconds" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "quiz_attempts" ADD COLUMN     "answer_key" JSONB,
ADD COLUMN     "attempt_number" INTEGER,
ADD COLUMN     "deadline_at" TIMESTAMPTZ,
ADD COLUMN     "option_orders" JSONB,
ADD COLUMN     "question_ids" UUID[],
ADD COLUMN     "started_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'submitted',
ADD COLUMN     "submitted_at" TIMESTAMPTZ,
ALTER COLUMN "score" DROP NOT NULL,
ALTER COLUMN "passed" DROP NOT NULL,
ALTER COLUMN "completed_at" DROP NOT NULL;

-- Existing attempts were all submitted; number them in the order they happened
UPDATE "quiz_attempts" a SET
  "attempt_number" = n.rn,
  "started_at" = COALESCE(a."completed_at", a."started_at"),
  "submitted_at" = a."completed_at"
FROM (
  SELECT "id", ROW_NUMBER() OVER (PARTITION BY "quiz_id", "user_id" ORDER BY "completed_at", "id") AS rn
  FROM "quiz_attempts"
) n
WHERE n."id" = a."id";
ALTER TABLE "quiz_attempts" ALTER COLUMN "attempt_number" SET NOT NULL;

-- AlterTable
ALTER TABLE "quiz_questions" ADD COLUMN     "accepted_answers" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "quizzes" ADD COLUMN     "questions_per_attempt" INTEGER,
ADD COLUMN     "review_mode" TEXT NOT NULL DEFAULT 'after_each_attempt',
ADD COLUMN     "shuffle_options" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "shuffle_questions" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "course_versions" (
    "id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "content_hash" TEXT NOT NULL,
    "published_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "published_by" UUID,

    CONSTRAINT "course_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "course_versions_course_id_version_key" ON "course_versions"("course_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "certificates_credential_id_key" ON "certificates"("credential_id");

-- CreateIndex
CREATE INDEX "quiz_attempts_user_id_quiz_id_status_idx" ON "quiz_attempts"("user_id", "quiz_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "quiz_attempts_quiz_id_user_id_attempt_number_key" ON "quiz_attempts"("quiz_id", "user_id", "attempt_number");

-- AddForeignKey
ALTER TABLE "course_versions" ADD CONSTRAINT "course_versions_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ── Rules Prisma cannot express ────────────────────────────────────────────

-- One open attempt per learner and quiz
CREATE UNIQUE INDEX "quiz_attempts_one_open" ON "quiz_attempts"("quiz_id", "user_id")
  WHERE "status" = 'in_progress';

ALTER TABLE "quiz_attempts" ADD CONSTRAINT "quiz_attempts_status_check"
  CHECK ("status" IN ('in_progress', 'submitted', 'expired'));
ALTER TABLE "quiz_attempts" ADD CONSTRAINT "quiz_attempts_closed_has_score_check"
  CHECK ("status" = 'in_progress' OR ("score" IS NOT NULL AND "passed" IS NOT NULL));
ALTER TABLE "quizzes" ADD CONSTRAINT "quizzes_review_mode_check"
  CHECK ("review_mode" IN ('after_each_attempt', 'after_passing', 'after_last_attempt', 'never'));
ALTER TABLE "quizzes" ADD CONSTRAINT "quizzes_questions_per_attempt_check"
  CHECK ("questions_per_attempt" IS NULL OR "questions_per_attempt" > 0);
ALTER TABLE "quiz_questions" ADD CONSTRAINT "quiz_questions_type_check"
  CHECK ("type" IN ('multiple_choice', 'true_false', 'text')) NOT VALID;
ALTER TABLE "lesson_progress" ADD CONSTRAINT "lesson_progress_rejected_seconds_check"
  CHECK ("rejected_seconds" >= 0);
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_revocation_check"
  CHECK (("revoked_at" IS NULL) = ("revocation_reason" IS NULL));

-- Version 1 snapshot for every published course, built with the same shape the API uses
INSERT INTO "course_versions" ("id", "course_id", "version", "snapshot", "content_hash", "published_at")
SELECT gen_random_uuid(), c."id", 1,
  jsonb_build_object(
    'sections', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', s."id", 'title', s."title", 'position', s."position")
                       ORDER BY s."position", s."id")
      FROM "course_sections" s WHERE s."course_id" = c."id"), '[]'::jsonb),
    'lessons', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', l."id", 'title', l."title", 'section_id', l."section_id", 'position', l."position",
               'content_type', l."content_type", 'requires_progress', l."requires_progress",
               'duration_s', l."duration_s", 'quiz_id', q."id", 'is_gating', COALESCE(q."is_gating", false))
             ORDER BY l."position", l."id")
      FROM "course_lessons" l LEFT JOIN "quizzes" q ON q."lesson_id" = l."id"
      WHERE l."course_id" = c."id" AND l."is_published" = true), '[]'::jsonb)
  ),
  'backfill', COALESCE(c."last_published_at", c."updated_at", now())
FROM "courses" c
WHERE c."status" = 'published';

UPDATE "courses" SET "version" = 1 WHERE "status" = 'published';
UPDATE "course_purchases" p SET "course_version" = 1
FROM "course_versions" v
WHERE v."course_id" = p."course_id" AND v."version" = 1;

-- New purchases are pinned to the course's current version, whichever code path inserts them
CREATE FUNCTION "course_purchases_pin_version"() RETURNS trigger AS $$
BEGIN
  IF NEW."course_version" IS NULL THEN
    SELECT v."version" INTO NEW."course_version"
    FROM "course_versions" v
    WHERE v."course_id" = NEW."course_id"
    ORDER BY v."version" DESC
    LIMIT 1;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "course_purchases_pin_version"
  BEFORE INSERT ON "course_purchases"
  FOR EACH ROW EXECUTE FUNCTION "course_purchases_pin_version"();
