-- How many times a student moved a session to another time (platform checklist part 24)
ALTER TABLE "bookings" ADD COLUMN "reschedule_count" INTEGER NOT NULL DEFAULT 0;
