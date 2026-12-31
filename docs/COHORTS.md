# Cohorts, live classes, study groups, peer review and group challenges (phase E)

A **cohort** is a group of enrolled learners taking one course together between two dates, with a weekly plan.

## Instructors

`/instructor/courses/:id/cohorts`:

- **Make a cohort**: name, dates, places. Each cohort gets a join code (no look-alike letters). Status: draft, open to join, running, finished.
- **People**: add learners (must be enrolled in the course) or mentors by email. Mentors can schedule classes, set work and challenges, and hide posts.
- **Live classes**: title, start, length and a Google Meet, Zoom or Teams link. Members are told in their inbox. The link is shown to members only from 15 minutes before until the class ends, and opening it marks them present (attendance per class). A recording link can be added afterwards.
- **Study groups**: formed automatically at a chosen size. **Learners under 18 are only grouped with other learners under 18.** Forming groups again replaces the old ones and their posts.
- **Peer-reviewed work**: instructions, due time, a rubric (criterion and top mark per line) and how many reviews each piece gets.
- **Group challenges**: a target number of practice answers, or of lessons finished, per study group between two times. Progress comes from the learning event stream.
- **Reported posts**: hide a post that a member reported.

## Learners

- `/cohorts`: their cohorts, and joining with a code (they must be enrolled in the course).
- `/cohorts/:id`: the weekly plan with lessons done, live classes with a Join button in the class window, their study group, work to hand in, and challenge standings.
- `/cohorts/groups/:id`: the group's private board. Only group members and the cohort's instructor and mentors can read it. Posts are plain text: **links, phone numbers and emails are removed**. Members can delete their own posts and report others.
- `/cohorts/assignments/:id`: hand in work, review classmates' work against the rubric, and see reviews of their own work with the average per criterion. **Names are hidden both ways.** Work can't change once a classmate has started reviewing it. A reviewer gets the piece with the fewest reviews that isn't theirs.

## Privacy

Cohort membership, class attendance, study group membership and posts, handed-in work and reviews written are in the learner's data export and are deleted with the account. See `docs/privacy/DATA_MAP.md`.

## API

All under `/cohorts`: `mine`, `course/:courseId`, `join`, `:id/leave`, `:id` (overview), `classes/:id/join`, `groups/:id`, `groups/:id/posts`, `posts/:id` (delete), `posts/:id/report`, `assignments/:id/submission`, `assignments/:id/mine`, `assignments/:id/review-next`, `reviews/:id`; for staff: `POST /cohorts`, `PATCH :id`, `:id/members`, `:id/classes`, `classes/:id`, `classes/:id/attendance`, `:id/groups/auto`, `:id/reported-posts`, `posts/:id/hide`, `:id/assignments`, `assignments/:id/submissions`, `:id/challenges`.
