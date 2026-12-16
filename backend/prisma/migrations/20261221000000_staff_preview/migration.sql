-- C-12: staff previews no longer create course purchases.
--
-- Opening a course as its own instructor or as an admin used to upsert a $0 purchase, which
-- then counted as an enrolment, listed the course under "My courses" and could feed XP and
-- certificates. Those rows are removed here. A row is removed only when all of these hold:
--   * nothing was paid for it (amount_paid = 0);
--   * its user is the course's own instructor, or an admin;
--   * no transaction points at it (so no payment, refund, receipt, payout or coupon redemption,
--     which all hang off the transaction);
--   * it is not an LMS (LTI) licence seat.
-- Anything with money attached stays as it is.

CREATE TEMP TABLE "_staff_preview_purchases" AS
SELECT cp."id"
FROM "course_purchases" cp
JOIN "courses" c ON c."id" = cp."course_id"
JOIN "users" u ON u."id" = cp."user_id"
LEFT JOIN "instructor_profiles" ip ON ip."id" = c."instructor_id"
WHERE cp."amount_paid" = 0
  AND (ip."user_id" = cp."user_id" OR u."role" = 'admin')
  AND NOT EXISTS (SELECT 1 FROM "transactions" t WHERE t."purchase_id" = cp."id")
  AND NOT EXISTS (SELECT 1 FROM "lti_enrollments" le WHERE le."purchase_id" = cp."id");

-- Preview progress goes first (the foreign key cascades too; this keeps the order explicit).
DELETE FROM "lesson_progress"
WHERE "purchase_id" IN (SELECT "id" FROM "_staff_preview_purchases");

DELETE FROM "course_purchases"
WHERE "id" IN (SELECT "id" FROM "_staff_preview_purchases");

DROP TABLE "_staff_preview_purchases";
