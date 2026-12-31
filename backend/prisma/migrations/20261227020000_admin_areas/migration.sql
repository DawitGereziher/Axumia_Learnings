-- Admin console areas an admin is limited to; empty means every area (checklist part 9)
ALTER TABLE "users" ADD COLUMN "admin_areas" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
