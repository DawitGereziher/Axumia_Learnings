# Grade 12 mock exams (phase C)

## For learners

`/exams` lists the published mock exams. Each exam page shows:

- **Predicted score** with a likely range, a confidence level and the chance of reaching the pass mark. It comes from the learner's mastery of the exam's topics (phase A) and, once they have sat mocks, from their last three results (60% mocks, 40% mastery). With little evidence the range is wide and the page says so.
- **Topics that would raise the score most**: each topic's share of the exam times what mastering it would add.
- **A 7-day plan**: two topics a day, about 15 questions each, with a button that starts adaptive practice on that topic.

A sitting is timed by the server. The page saves answers as they are given (and keeps a copy on the device, so a dropped connection loses nothing), counts down, and hands the exam in when time is up. Answers saved up to 30 seconds after the deadline still count. The result shows the score, the score by topic, every question with the right answer and explanation, and an updated prediction and plan. Every answer is recorded as mastery evidence with the source `exam`.

## For schools and tutors

Owners and admins of an organisation (`/organisations/:id`) get **Mock exam results**: each member's number of sittings and their last and best score per exam.

## Blueprints

A blueprint is the shape of an exam: `slug`, `title` (and `title_am`), `stream` (`natural`, `social` or `common`), `subject`, `grade`, `duration_min`, `question_count`, `pass_percent`, and `sections`: how many questions to draw from each topic (a skill and everything under it in the skills map). Questions beyond the sections come from the whole subject.

Questions come from **published question banks** of the same subject with grade 12 or no grade, and not tied to a course. Each sitting avoids questions the learner saw in their last five sittings when there are enough others. If a subject has fewer questions than the blueprint asks for, the sitting is shorter and its time is cut in proportion; below 10 questions it can't start.

Admins manage blueprints at `/admin/exams`: import or update by JSON (`PUT /exams/admin/blueprints`), and publish, return to draft or archive.

## Seed data

`npm run skills:seed` adds five blueprints from `prisma/seed-data/exam-blueprints.json` (mathematics published, physics, chemistry, biology and English as drafts) and a 30-question Grade 12 mathematics sample bank (`bank-grade12-maths-exam.json`).

Both are **starting samples written by Axumia**, not past national exam papers. The format (30 questions in 60 minutes) is a practice format, and each blueprint says so to learners. Before launch:

- a Grade 12 teacher per subject should review and extend the questions, and
- someone should check the number of questions and time for each subject against the current national exam, and update the blueprints.

Using real past papers needs permission from whoever holds the rights to them.

## API

- `GET /exams`, `GET /exams/:slug`, `GET /exams/history`
- `POST /exams/attempts` (start or resume), `GET /exams/attempts/:id`, `PUT /exams/attempts/:id/answers`, `POST /exams/attempts/:id/submit`, `GET /exams/attempts/:id/result`
- `GET /exams/org/:orgId/results` (organisation owners and admins)
- `GET|PUT /exams/admin/blueprints`, `PATCH /exams/admin/blueprints/:id/status` (admin, content area)
