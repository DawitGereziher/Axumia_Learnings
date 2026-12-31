-- Phase 6: accessibility and localisation (see docs/phases/PHASE_6.md)

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "calendar" VARCHAR(16) NOT NULL DEFAULT 'gregory',
ADD COLUMN     "locale" VARCHAR(16),
ADD COLUMN     "time_zone" VARCHAR(64);

-- CreateTable
CREATE TABLE "lesson_text_tracks" (
    "id" UUID NOT NULL,
    "lesson_id" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "language" VARCHAR(16) NOT NULL,
    "label" VARCHAR(100) NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "body" TEXT NOT NULL,
    "cue_count" INTEGER NOT NULL DEFAULT 0,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lesson_text_tracks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "lesson_text_tracks_lesson_id_kind_language_key" ON "lesson_text_tracks"("lesson_id", "kind", "language");

-- AddForeignKey
ALTER TABLE "lesson_text_tracks" ADD CONSTRAINT "lesson_text_tracks_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "course_lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Allowed values (kept in step with src/common/i18n/locales.ts and src/text-tracks/text-track.ts)
ALTER TABLE "users" ADD CONSTRAINT "users_calendar_check" CHECK ("calendar" IN ('gregory', 'ethiopic'));
ALTER TABLE "lesson_text_tracks" ADD CONSTRAINT "lesson_text_tracks_kind_check" CHECK ("kind" IN ('captions', 'subtitles', 'descriptions', 'transcript'));
ALTER TABLE "lesson_text_tracks" ADD CONSTRAINT "lesson_text_tracks_cue_count_check" CHECK ("cue_count" >= 0);
