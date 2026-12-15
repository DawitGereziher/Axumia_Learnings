-- Feature audit: the instructor, not the student, chooses a slot's session type (B-01).
ALTER TABLE "availability_slots" ADD COLUMN "session_type" TEXT NOT NULL DEFAULT '1-on-1';
