-- Phase A: skills map, question banks, learning events, mastery and practice (docs/MASTERY.md)
-- CreateTable
CREATE TABLE "skills" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "name_am" VARCHAR(200),
    "description" TEXT,
    "parent_id" UUID,
    "framework" VARCHAR(20) NOT NULL DEFAULT 'curriculum',
    "subject" VARCHAR(60),
    "grade" INTEGER,
    "position" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "skills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lesson_skills" (
    "lesson_id" UUID NOT NULL,
    "skill_id" UUID NOT NULL,

    CONSTRAINT "lesson_skills_pkey" PRIMARY KEY ("lesson_id","skill_id")
);

-- CreateTable
CREATE TABLE "question_skills" (
    "question_id" UUID NOT NULL,
    "skill_id" UUID NOT NULL,

    CONSTRAINT "question_skills_pkey" PRIMARY KEY ("question_id","skill_id")
);

-- CreateTable
CREATE TABLE "question_banks" (
    "id" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "subject" VARCHAR(60),
    "grade" INTEGER,
    "language" VARCHAR(10) NOT NULL DEFAULT 'en',
    "purpose" VARCHAR(20) NOT NULL DEFAULT 'practice',
    "status" VARCHAR(20) NOT NULL DEFAULT 'draft',
    "course_id" UUID,
    "owner_user_id" UUID NOT NULL,
    "source" VARCHAR(300),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "question_banks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_questions" (
    "id" UUID NOT NULL,
    "bank_id" UUID NOT NULL,
    "skill_id" UUID,
    "type" VARCHAR(20) NOT NULL DEFAULT 'multiple_choice',
    "stem" TEXT NOT NULL,
    "options" TEXT[],
    "correct" TEXT NOT NULL,
    "accepted_answers" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "explanation" TEXT,
    "difficulty" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" VARCHAR(20) NOT NULL DEFAULT 'published',
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "bank_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "learning_events" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "source" VARCHAR(20) NOT NULL,
    "course_id" UUID,
    "lesson_id" UUID,
    "skill_ids" UUID[],
    "item_ref" VARCHAR(80),
    "correct" BOOLEAN,
    "value" DOUBLE PRECISION,
    "occurred_at" TIMESTAMPTZ NOT NULL,
    "received_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "metadata" JSONB,

    CONSTRAINT "learning_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "skill_masteries" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "skill_id" UUID NOT NULL,
    "p_known" DOUBLE PRECISION NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "correct" INTEGER NOT NULL DEFAULT 0,
    "last_seen_at" TIMESTAMPTZ,
    "half_life_h" DOUBLE PRECISION NOT NULL DEFAULT 24,
    "next_review_at" TIMESTAMPTZ,
    "mastered_at" TIMESTAMPTZ,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "skill_masteries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "practice_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "course_id" UUID,
    "skill_id" UUID,
    "status" VARCHAR(20) NOT NULL DEFAULT 'open',
    "items" JSONB NOT NULL,
    "answered" INTEGER NOT NULL DEFAULT 0,
    "correct" INTEGER NOT NULL DEFAULT 0,
    "max_items" INTEGER NOT NULL DEFAULT 10,
    "started_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ,
    "result" JSONB,

    CONSTRAINT "practice_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "practice_answers" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "client_id" VARCHAR(64) NOT NULL,
    "item_ref" VARCHAR(80) NOT NULL,
    "skill_id" UUID,
    "answer" TEXT NOT NULL,
    "is_correct" BOOLEAN NOT NULL,
    "answered_at" TIMESTAMPTZ NOT NULL,
    "received_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "practice_answers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "skills_slug_key" ON "skills"("slug");

-- CreateIndex
CREATE INDEX "skills_parent_id_position_idx" ON "skills"("parent_id", "position");

-- CreateIndex
CREATE INDEX "skills_framework_subject_grade_idx" ON "skills"("framework", "subject", "grade");

-- CreateIndex
CREATE INDEX "lesson_skills_skill_id_idx" ON "lesson_skills"("skill_id");

-- CreateIndex
CREATE INDEX "question_skills_skill_id_idx" ON "question_skills"("skill_id");

-- CreateIndex
CREATE INDEX "question_banks_status_purpose_idx" ON "question_banks"("status", "purpose");

-- CreateIndex
CREATE INDEX "question_banks_course_id_idx" ON "question_banks"("course_id");

-- CreateIndex
CREATE INDEX "bank_questions_skill_id_status_idx" ON "bank_questions"("skill_id", "status");

-- CreateIndex
CREATE INDEX "bank_questions_bank_id_position_idx" ON "bank_questions"("bank_id", "position");

-- CreateIndex
CREATE INDEX "learning_events_user_id_occurred_at_idx" ON "learning_events"("user_id", "occurred_at");

-- CreateIndex
CREATE INDEX "learning_events_kind_occurred_at_idx" ON "learning_events"("kind", "occurred_at");

-- CreateIndex
CREATE INDEX "learning_events_course_id_occurred_at_idx" ON "learning_events"("course_id", "occurred_at");

-- CreateIndex
CREATE INDEX "skill_masteries_user_id_next_review_at_idx" ON "skill_masteries"("user_id", "next_review_at");

-- CreateIndex
CREATE INDEX "skill_masteries_skill_id_idx" ON "skill_masteries"("skill_id");

-- CreateIndex
CREATE UNIQUE INDEX "skill_masteries_user_id_skill_id_key" ON "skill_masteries"("user_id", "skill_id");

-- CreateIndex
CREATE INDEX "practice_sessions_user_id_started_at_idx" ON "practice_sessions"("user_id", "started_at");

-- CreateIndex
CREATE UNIQUE INDEX "practice_answers_session_id_client_id_key" ON "practice_answers"("session_id", "client_id");

-- AddForeignKey
ALTER TABLE "skills" ADD CONSTRAINT "skills_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_skills" ADD CONSTRAINT "lesson_skills_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "course_lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_skills" ADD CONSTRAINT "lesson_skills_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "skills"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_skills" ADD CONSTRAINT "question_skills_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "quiz_questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_skills" ADD CONSTRAINT "question_skills_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "skills"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_questions" ADD CONSTRAINT "bank_questions_bank_id_fkey" FOREIGN KEY ("bank_id") REFERENCES "question_banks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_questions" ADD CONSTRAINT "bank_questions_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "skills"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_answers" ADD CONSTRAINT "practice_answers_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "practice_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

