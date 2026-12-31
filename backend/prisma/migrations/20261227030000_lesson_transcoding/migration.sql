-- Uploaded lesson videos are transcoded into HLS in several qualities (checklist part 17)
ALTER TABLE "course_lessons" ADD COLUMN "transcode_status" VARCHAR(20);
ALTER TABLE "course_lessons" ADD COLUMN "transcode_error" VARCHAR(500);
ALTER TABLE "course_lessons" ADD COLUMN "transcoded_from" TEXT;
ALTER TABLE "course_lessons" ADD COLUMN "poster_key" TEXT;
