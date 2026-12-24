-- Leaderboards for learners and instructors (docs/LEADERBOARD.md).

-- AlterTable: the course each XP award came from, so course boards and refunds can be applied
ALTER TABLE "xp_logs" ADD COLUMN "course_id" UUID;

-- Fill it in for existing awards from their metadata
UPDATE "xp_logs" l
SET "course_id" = cl."course_id"
FROM "course_lessons" cl
WHERE l."reason" = 'lesson_complete'
  AND l."course_id" IS NULL
  AND cl."id"::text = l."metadata"->>'lesson_id';

UPDATE "xp_logs" l
SET "course_id" = cl."course_id"
FROM "quizzes" q
JOIN "course_lessons" cl ON cl."id" = q."lesson_id"
WHERE l."reason" IN ('quiz_passed', 'quiz_perfect')
  AND l."course_id" IS NULL
  AND q."id"::text = l."metadata"->>'quiz_id';

UPDATE "xp_logs" l
SET "course_id" = c."id"
FROM "courses" c
WHERE l."reason" = 'course_complete'
  AND l."course_id" IS NULL
  AND c."id"::text = l."metadata"->>'course_id';

-- CreateIndex
CREATE INDEX "xp_logs_created_at_idx" ON "xp_logs"("created_at");

-- CreateIndex
CREATE INDEX "xp_logs_course_id_created_at_idx" ON "xp_logs"("course_id", "created_at");

-- CreateTable
CREATE TABLE "leaderboard_preferences" (
    "user_id" UUID NOT NULL,
    "learner_visibility" VARCHAR(12) NOT NULL DEFAULT 'public',
    "instructor_visible" BOOLEAN NOT NULL DEFAULT true,
    "excluded_at" TIMESTAMPTZ,
    "excluded_reason" VARCHAR(300),
    "excluded_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leaderboard_preferences_pkey" PRIMARY KEY ("user_id"),
    CONSTRAINT "leaderboard_preferences_learner_visibility_check"
        CHECK ("learner_visibility" IN ('public', 'anonymous', 'hidden'))
);

-- AddForeignKey
ALTER TABLE "leaderboard_preferences" ADD CONSTRAINT "leaderboard_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Indexes the instructor board reads by time
CREATE INDEX "lesson_progress_completed_at_idx" ON "lesson_progress"("completed_at");
