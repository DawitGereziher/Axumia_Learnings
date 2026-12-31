# Experiments, daily totals, recommendations and reminders (phase H)

## Feature switches and experiments

Staff manage them at **Admin → Experiments and totals** (`/insights/admin/flags`, full admins only).

- A **switch** turns a feature on for a share of an audience (everyone, learners, instructors or adults). Who is in the share comes from a hash of the key and the person's id, so a person always gets the same answer and nothing is stored.
- An **experiment** has versions with weights, `control` first, and a success measure picked before it starts: finished a lesson, enrolled in a course, answered practice, or finished a mock exam. The first time someone in the experiment loads their flags (`GET /flags`), the version they got is recorded. Results compare, for each version, the share of people who did each thing within 14 days of first seeing it, with a two-sided p value against control, and say "not enough people yet" until every version has 100.
- **Learners under 18 never take part** in experiments; they always get control and are not recorded.
- The versions of a started experiment cannot change, so results stay honest. To try something else, make a new experiment.
- `GET /flags/public` lists plain switches that are on for everyone, for pages shown before sign-in.

The web and mobile apps read flags from `GET /flags`; a feature that should be switchable checks its key there. No feature is behind a flag yet.

## Daily totals (the analytics store)

Each morning a job counts yesterday and the day before (Addis Ababa days) from records the platform already keeps: new accounts, active learners, enrolments, lessons finished, practice answers, mock exams finished and tutor questions. Only the totals are stored (`metric_daily`); no new tracking of anyone is added, and there are no third-party analytics scripts. Staff see the last 30 days on the same admin page and can count a past range again.

## Recommendations

The learner's dashboard shows **Suggested for you**: how many skills are due for review, the three skills they find hardest (from the mastery model), and up to six courses: first what other learners of their courses went on to take, then the most taken in their subjects. It uses only their own records and course totals.

## Reminders for stopped courses (at-risk alerts)

At 10:00 each morning, a learner who started a course and has done nothing in it for 7 to 45 days gets one in-app reminder ("Pick up where you left off"), for the course they left most recently. A person gets at most one reminder a week, the same course at most every three weeks, and never by email or SMS. People can switch course notifications off in their notification settings.

On Mondays, owners and admins of each organisation get one note with how many members have stopped a course they were given, linking to the organisation dashboard (phase G).

## Privacy

Experiment versions seen and reminders sent are in the person's data export and are deleted with the account. Daily totals hold no personal data. See `docs/privacy/DATA_MAP.md`.
