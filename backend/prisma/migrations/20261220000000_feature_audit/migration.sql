-- Feature audit: the instructor, not the student, chooses a slot's session type (B-01).
ALTER TABLE "availability_slots" ADD COLUMN "session_type" TEXT NOT NULL DEFAULT '1-on-1';

-- Feature audit: one upvote per user per Q&A question, toggled (L-07).
-- CreateTable
CREATE TABLE "lesson_question_upvotes" (
    "id" UUID NOT NULL,
    "question_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lesson_question_upvotes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lesson_question_upvotes_user_id_idx" ON "lesson_question_upvotes"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "lesson_question_upvotes_question_id_user_id_key" ON "lesson_question_upvotes"("question_id", "user_id");

-- AddForeignKey
ALTER TABLE "lesson_question_upvotes" ADD CONSTRAINT "lesson_question_upvotes_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "lesson_questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_question_upvotes" ADD CONSTRAINT "lesson_question_upvotes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Feature audit: demo resources were inserted at every boot with "#" links (X-03); hide them.
UPDATE "resources" SET "is_active" = false WHERE "file_url" = '#';
