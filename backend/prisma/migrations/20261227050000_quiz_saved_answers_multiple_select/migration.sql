-- Answers saved while a quiz attempt is open (platform checklist part 19)
-- AlterTable
ALTER TABLE "quiz_attempts" ADD COLUMN     "saved_answers" JSONB,
ADD COLUMN     "saved_at" TIMESTAMPTZ;


-- "Choose all that apply" questions: correct holds the right option indexes, e.g. '0,2'
ALTER TABLE "quiz_questions" DROP CONSTRAINT "quiz_questions_type_check";
ALTER TABLE "quiz_questions" ADD CONSTRAINT "quiz_questions_type_check"
  CHECK ("type" IN ('multiple_choice', 'multiple_select', 'true_false', 'text'));
