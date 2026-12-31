# Skills, mastery and practice (phase A)

Phase A of the advanced platform plan: Axumia keeps a record of what each learner knows, and uses
it for a daily review, adaptive practice and placement tests. Phase B's tutor, phase C's score
prediction and phase H's recommendations all read this record.

## What learners get

| Page | What it does |
|---|---|
| `/practice` | Today's review (skills that are fading), practice by course or by subject, placement tests, and a switch to download a session for offline use |
| `/practice/:id` | One session: a question at a time, instant feedback with the explanation, a summary at the end |
| `/my-skills` | Mastered, learning and fading skills grouped by unit, with what is due for review |
| `/skills` | The public skills map |

Instructors tag their course at `/instructor/courses/:id/skills` and write practice questions at
`/instructor/question-banks`. Staff manage the map at `/admin/skills` (content area).

## The skills map

`skills` is a tree: subject → grade → unit → skill (any depth). `framework` is `curriculum`
(Ethiopian Grade 9–12) or `job` (skills for work). Mastery is tracked on **leaf** skills (those with
nothing below them); tagging a lesson with a unit counts for every skill under it.

The starting map is `backend/prisma/seed-data/skills-map.json`: ten subjects' units per grade,
detailed skills for four Grade 9 maths units, and four groups of work skills. It is a **draft**:
the unit names follow the 2023 secondary curriculum as far as we could check, and a subject
teacher for each subject should review them. Load it with

```bash
DATABASE_URL=postgresql://... npm run skills:seed     # in backend/
```

or paste the file into **Admin → Skills map → Import**. Both add or update by slug and delete
nothing, so they are safe to run again. The seed also adds a sample public practice bank of 33
Grade 9 maths questions (`practice-grade9-maths.json`) when there is an admin account; a maths
teacher should review it before launch.

A skill that is in use (tagged, has questions or learner records) is switched off rather than
deleted.

## Tagging

- `PUT /api/skills/lessons/:lessonId` — the skills a lesson teaches.
- `PUT /api/skills/questions/:questionId` — the skills a quiz question tests. A question with no
  skills counts toward its lesson's skills.
- Only the course's instructor or an admin may tag.

## Question banks

`question_banks` hold practice questions (`bank_questions`), graded with the same rules as quizzes
(`backend/src/quiz/grading.ts`). A bank is either public (made by staff) or belongs to one course
(made by its instructor) and then serves only learners with access to that course.

`purpose` is `practice` (answers and explanations are shown after each question, and may be
downloaded for offline sessions) or `exam` (phase C mock exams: answers never leave the server
before the question is answered). A question that learners have answered is retired, not deleted.

## The learner model

`backend/src/mastery/mastery-model.ts` — pure functions, tested in `mastery-model.spec.ts`.

**Bayesian knowledge tracing** keeps `p_known`, the probability that the learner knows a skill.
Each answer is evidence, allowing for a lucky guess (from the question type: ½ for true/false,
1/n for multiple choice, 0.1 for choose-all, 0.05 for a typed answer) and a slip (0.1). After
the evidence comes a chance of having learned from the attempt (0.15).

| Setting | Value |
|---|---|
| Prior for a new skill | 0.2 (placement tests start at 0.5: undecided) |
| Mastered | `p_known` ≥ 0.95 after at least 3 answers |
| Lost mastery | `p_known` falls below 0.6 |
| Lesson can be skipped | every skill of the lesson ≥ 0.85 |

**Recall** decays with a half-life: after *t* hours, recall = 2^(−t / half-life). The half-life
starts at 24 hours, grows with each correct answer that came after a gap (more when the gap was
long — the spacing effect), and shrinks after a wrong answer (×0.4). Answers less than an hour apart
don't stretch it. A skill is due for review when recall falls below 0.7; a mastered skill shows as
**fading** then.

Every answer is applied in device time order, so answers that sync late from an offline queue
still count correctly and never move "last seen" backwards.

## Where the evidence comes from

| Source | Effect |
|---|---|
| Graded quiz (not a staff preview) | each answer moves its question's skills (or the lesson's) |
| Daily review and practice | each answer moves its skill |
| Placement test | each answer moves its skill with learning switched off |
| Finished lesson | an event in the stream; no change to mastery (only answers are evidence) |

Every answer and finished lesson is also a row in `learning_events`, the event stream that
phases B and H read.

## Sessions

- **Daily review** (`kind: review`): up to 10 questions, one per skill, due skills first (lowest
  recall), then the weakest started skills. Questions answered correctly in the last 72 hours are
  avoided.
- **Adaptive practice** (`kind: adaptive`, for a course or a subtree of the map): two weak skills
  for every fading one, then new skills; each question's difficulty is chosen near the learner's
  ability on that skill.
- **Placement test** (`kind: placement`): up to 15 questions, each on the skill we are least sure
  about, at most twice per skill. The result lists the skills known and, for a course, the lessons
  the learner could skip. Skipping never completes a lesson: certificates still need the lessons
  and quizzes they always did.

### Offline answers

`POST /api/practice/sessions` with `offline: true` returns practice questions with their answers,
so the app can give feedback with no connection. Answers are sent later in batches to
`POST /api/practice/sessions/:id/answers`, each with a `client_id` made by the app: a batch sent
twice counts once. The server grades every answer again and never trusts the app's mark. Device
times are kept, but clamped to the session's start and to the last 30 days.

The web app keeps unsent answers in local storage (`web/src/lib/practice.ts`) and sends them when
the connection comes back.

## API

| Route | Who |
|---|---|
| `GET /api/skills`, `GET /api/skills/:id` | public |
| `POST /api/skills/admin`, `POST /api/skills/admin/import`, `PATCH`/`DELETE /api/skills/admin/:id` | admin (content area) |
| `GET /api/skills/courses/:courseId/tags`, `PUT /api/skills/lessons/:id`, `PUT /api/skills/questions/:id` | the course's instructor, admin |
| `GET /api/mastery/me`, `GET /api/mastery/me/courses/:courseId` | signed in |
| `GET /api/practice/today`, `GET`/`POST /api/practice/sessions`, `GET /api/practice/sessions/:id`, `POST .../answers`, `.../finish`, `.../placement-answer` | signed in |
| `/api/question-banks/...` | instructors (their courses' banks), admin (all) |

## Privacy

`learning_events`, `skill_masteries` and `practice_sessions` are in the data export and are
deleted with the account (`docs/privacy/DATA_MAP.md`). Practice answers are in the export through
the event stream.

## Not done yet

- AI suggestions for tags and AI-drafted practice questions come with phase B's instructor co-pilot.
- The phone app's practice screen and offline downloads come with phase D.
- Subject teachers need to review the starting map and the sample bank.
