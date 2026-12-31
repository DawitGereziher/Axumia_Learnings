# Leaderboards for learners and instructors

This document reviews the leaderboard as it was, lists its gaps, and describes the design that
replaces it: one leaderboard for learners and a separate one for instructors, with time periods,
per-course boards, anti-gaming rules and privacy controls. Defaults that were chosen without a
decision from the product owner are collected in [Defaults chosen](#defaults-chosen); each one is a
single setting.

## 1. What existed

| Part | What it did |
| --- | --- |
| Data | `user_stats` (total XP, level, streaks), `xp_logs` (one row per award), `user_badges`. |
| Earning | Since the feature audit (F-05) the server awards XP itself: lesson complete 20, quiz pass 50 or perfect 100, course complete 200, confirmed session 30, daily check-in 5, streak bonus 100 at 7 and 30 days. Each award is checked against the database and given once. |
| API | `GET /api/gamification/leaderboard` (public): the top 50 rows of `user_stats` by all-time `total_xp`, with first name and last initial, avatar, XP, level and live streak. Suspended and deleted accounts were left out. |
| Web | `/leaderboard`: podium for the top 3, a table, a name search and "Top 10" / "streak" filters applied to the same 50 rows in the browser. |
| Mobile | Profile → "XP Leaderboard & Badges": my XP card and the same 50 rows (titled "Top 10 Learners"). |

## 2. Gaps

1. **Instructors had no leaderboard.** Teaching was not recognised anywhere; the instructor directory
   was only sorted by a plain average rating, where one five-star review beats a hundred 4.8s.
2. **All time only.** Early accounts keep the top places for ever; a new learner has no realistic
   chance, which is the opposite of what a leaderboard is for.
3. **No per-course board.** Learners could only compare themselves with the whole platform.
4. **XP stayed after a refund or a cancelled session.** Buy, finish quickly, refund: the XP and
   the rank stayed. A session confirmed and later cancelled kept its 30 XP.
5. **No limit on one day.** Racing through a cheap course in one sitting counted in full.
6. **Staff and unverified accounts could rank.** Admins with XP appeared; throwaway accounts
   without a confirmed email counted like real learners.
7. **No privacy choice.** Every learner with XP was listed publicly by name and photo, with no way
   to opt out. Minors (phase 7 age check) were listed like adults.
8. **No "where am I".** Anyone outside the top 50 never saw their own position.
9. **Ties were broken by user id**, which is arbitrary.
10. **The web filters only re-sorted the same 50 rows**, so "streak leaders" was not a real ranking.

## 3. Design

Two boards, because learners and instructors do different things and must never compete with each
other. Both are computed on the server from records that already exist, in SQL, and cached for a
short time.

### 3.1 Learner leaderboard

**Score: leaderboard XP earned in the period.** XP is already a well-understood, server-verified
measure of learning effort (lessons, quizzes, courses, sessions, consistency). The board counts the
XP from `xp_logs` that falls in the period, after the rules below.

| Rule | Why |
| --- | --- |
| XP tied to a course counts only while the learner still has access to it (purchase not refunded or revoked). | Refunds remove the reward; this also covers licence revocations (LTI). |
| Session XP counts only while the booking is confirmed or completed. | Cancelled, rejected and no-show bookings stop counting. |
| At most **500 leaderboard XP per learning day** (Addis Ababa calendar day). | Steady learning beats one burst; limits bulk-completing cheap content. |
| Learners must have a **confirmed email address** and an active account; admins are never ranked. | Throwaway accounts can't fill the board; staff aren't learners. |
| Ties share a rank (1, 2, 2, 4); within a tie, whoever reached the score first is listed first. | Fair and stable. |

These rules affect the leaderboard only. Levels, badges and total XP are unchanged.

**Periods.** `week` (Monday 00:00 to Sunday, Addis Ababa time), `month` (calendar month), `quarter`
and `all`. Week and month reset, so every learner gets a fresh start. The web and mobile apps show
week (default), month and all time.

**Scopes.** `global`, or one `course`. A course board is visible only to learners who have access
to that course, its instructor and admins, because a public course board would reveal who is
enrolled in what. It counts only XP from that course.

**Row shown publicly:** rank, display name (first name and last initial), avatar, period XP, level,
live streak. No ids, emails or full surnames. A signed-in viewer also sees which row is theirs.

**My standing** (signed in): rank in each period, XP, how many XP to pass the next person, the share
of ranked learners at or below them, and why they are not ranked if they aren't (no XP yet, email not
confirmed, hidden by choice).

### 3.2 Instructor leaderboard

Instructors are ranked on **teaching impact and quality**, never on revenue, prices or sales: those
are private, and ranking on them would reward expensive courses rather than good teaching.

**Teaching points in the period:**

| Event (learners in the instructor's courses) | Points |
| --- | --- |
| A learner finishes a lesson | 2 |
| A learner passes a quiz for the first time | 5 |
| A learner completes a course | 25 |
| A live session (booking or help session) is completed without a monitoring flag | 15 |
| The instructor answers a learner's question in their course Q&A (once per question) | 3 |
| A session flagged `no_start` or `early_end` | −10 |

**Quality factor.** Points are multiplied by a factor from 0.6 to 1.0 based on the instructor's
**Bayesian average rating** across visible course reviews and session reviews:
`rating = (C × m + sum of ratings) / (m + number of ratings)`, with `m = 5` and `C` the platform
average (4.0 when there are no reviews yet). `factor = 0.6 + 0.4 × (rating − 1) / 4`. A single
review barely moves the rating; many good reviews move it a lot; a badly rated instructor keeps
some credit for real teaching but falls behind.

**Anti-gaming.**

- Each learner adds **at most 100 points** per instructor per period, so fake student accounts
  can't carry an instructor. Only learners with a confirmed email count.
- The instructor's own account never counts as their learner; staff previews create no progress.
- Refunded or revoked enrolments don't count.
- Monitoring flags (phase 3 session checks) subtract points.

**Who is ranked:** active accounts with an approved identity check (`kyc_status = approved`) and an
active instructor profile, with more than 0 points in the period.

**Row shown publicly:** rank, profile id (for the link to the public profile), full name and photo
(already public on instructor profiles), headline, average rating and number of reviews, learners
taught in the period, course completions, sessions delivered, score.

**My teaching standing** (instructors): rank per period and the full breakdown (each component,
learners capped, the quality factor, penalties), so they can see what to improve.

**Periods.** The same four; the apps show month (default), quarter and all time, because teaching
results build up more slowly than learning.

### 3.3 Privacy and opt-out (builds on phase 7)

Stored in a new table `leaderboard_preferences`, one row per person who changed anything.

| Setting | Values | Default |
| --- | --- | --- |
| `learner_visibility` | `public` (name and photo), `anonymous` (counted and ranked as "Anonymous learner", no photo), `hidden` (not on public boards; you still see your own position) | `public` |
| `instructor_visible` | `true` / `false` | `true` |

- **Minors** (`age_status` of `minor_pending`, `minor_consented` or `minor_refused`) are never shown
  by name or photo: `public` is treated as `anonymous`. They can still choose `hidden`.
- **Hidden** people are left out of the ranking entirely, so the public ranks have no gaps that
  would hint at them. Their private rank is where they would stand.
- **Admin exclusion.** An admin can take someone off the boards (for example after cheating) with a
  reason; the person is told in their own standing that they are excluded.
- The **data export** includes the preferences row; **account deletion** removes it (deleted accounts
  were already left out).
- No new personal data is collected; the boards are computed from existing records.

### 3.4 API

| Route | Access | Purpose |
| --- | --- | --- |
| `GET /api/leaderboards/learners?period=&course_id=` | Public; course boards need access to the course | Top learners for the period |
| `GET /api/leaderboards/instructors?period=` | Public | Top instructors for the period |
| `GET /api/leaderboards/me?course_id=` | Signed in | My learner standing for each period; my teaching standing if I teach; courses I can open a board for |
| `GET /api/leaderboards/preferences` | Signed in | My settings and what they mean for me |
| `PUT /api/leaderboards/preferences` | Signed in | Change my settings |
| `PUT /api/leaderboards/admin/exclusions/:userId` | Admin | Exclude someone, with a reason |
| `DELETE /api/leaderboards/admin/exclusions/:userId` | Admin | Lift an exclusion |

`GET /api/gamification/leaderboard` stays for older app versions and returns the old shape (all time),
now with the privacy and eligibility rules applied.

### 3.5 Web and mobile

- **Web `/leaderboard`:** tabs for Learners and Instructors; period buttons; a course picker for
  signed-in learners; a "Your position" card (or "Your teaching position" with the breakdown on the
  Instructors tab); the board with a podium for the top three; a "Leaderboard privacy" panel to
  change visibility. Instructor rows link to the public profile.
- **Mobile:** the same tabs, period chips, my-position card, the board, and a privacy sheet.

### 3.6 Performance

Each board is one SQL query over indexed tables (`xp_logs` gets a `course_id` column, filled in for
existing rows from their metadata, and indexes on `created_at` and `(course_id, created_at)`).
Results are cached in memory for 60 seconds per board and period; changing a preference clears the
cache. At much larger scale the same queries can fill a snapshot table on a schedule.

## Defaults chosen

| Setting | Default | Change with |
| --- | --- | --- |
| Rows per board | 50 | `LEADERBOARD_SIZE` |
| Leaderboard XP per learner per day | 500 | `LEADERBOARD_DAILY_XP_CAP` |
| Confirmed email needed to be ranked | yes | `LEADERBOARD_REQUIRE_VERIFIED_EMAIL=false` |
| Points one learner can add to an instructor per period | 100 | `LEADERBOARD_INSTRUCTOR_LEARNER_CAP` |
| Cache time | 60 seconds | `LEADERBOARD_CACHE_SECONDS` |
| Instructor point values, rating prior and factor range | as in 3.2 | `INSTRUCTOR_POINTS` in `backend/src/leaderboard/scoring.ts` |
| Default period shown | week for learners, month for instructors | the apps |
| New learners' visibility | public (minors anonymous) | `learner_visibility` default |
| Period boundaries | Addis Ababa calendar (weeks start Monday) | `LEARNING_TIME_ZONE` |

## Not in this change

- An admin screen for exclusions (the API exists).
- Category boards for instructors and friends-only boards for learners.
- Push or email notices when someone's rank changes.
