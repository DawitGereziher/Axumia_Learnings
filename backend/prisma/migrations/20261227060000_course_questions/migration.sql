-- Q&A for a whole course as well as one lesson, with editing and moderation (platform checklist part 23)

ALTER TABLE "lesson_answers" ADD COLUMN "edited_at" TIMESTAMPTZ,
ADD COLUMN "hidden_reason" VARCHAR(300),
ADD COLUMN "is_hidden" BOOLEAN NOT NULL DEFAULT false;

-- Existing questions take the course of their lesson before the column becomes required
ALTER TABLE "lesson_questions" ADD COLUMN "course_id" UUID,
ADD COLUMN "edited_at" TIMESTAMPTZ,
ADD COLUMN "hidden_reason" VARCHAR(300),
ADD COLUMN "is_hidden" BOOLEAN NOT NULL DEFAULT false;
UPDATE "lesson_questions" q SET "course_id" = l."course_id"
  FROM "course_lessons" l WHERE l."id" = q."lesson_id";
ALTER TABLE "lesson_questions" ALTER COLUMN "course_id" SET NOT NULL,
ALTER COLUMN "lesson_id" DROP NOT NULL;

CREATE INDEX "lesson_answers_question_id_idx" ON "lesson_answers"("question_id");
CREATE INDEX "lesson_questions_course_id_created_at_idx" ON "lesson_questions"("course_id", "created_at");
CREATE INDEX "lesson_questions_lesson_id_idx" ON "lesson_questions"("lesson_id");

ALTER TABLE "lesson_questions" ADD CONSTRAINT "lesson_questions_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
