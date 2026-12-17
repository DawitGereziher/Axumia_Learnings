# Feature audit — broken, wrong and unfinished features

Scan of every feature and user action in the backend (`backend/`, `D-auth/`), the web app (`web/`) and the mobile app (`mobile/`), done on top of phase 7 (`phase-7/privacy-data-protection`). Each item was checked by reading the code on both sides of the call (client and server). A box is ticked only when the fix is in this branch and its tests, type checks and builds pass.

Severity: **H** breaks a main user flow (sign-in, buying, lessons, bookings, payouts, certificates); **M** wrong or half-built; **L** small.

Paths: the API is under `/api` except D-auth (`/auth`), health, LTI launch and `/content`.

Decisions taken without the owner (he asked for no questions) are marked **Default:** and can be changed.

---

## 1. Sign-in and account

- [x] **S-01 (H) Email verification can't be finished on web or mobile.** Sign-up and "resend" email a 6-digit code (`D-auth/core/AuthManager.js`), but no screen calls `POST /auth/verify-email`. Every route with `@RequireVerifiedEmail` (checkout, bookings, help requests, reviews, course creation, instructor profile, Q&A) answers 403 `EMAIL_NOT_VERIFIED`, so a new user can't buy anything. Web settings also says a "link" was sent. Fix: a verify-email page on web (`/verify-email`) and a screen on mobile, reachable from settings/profile, after sign-up, and whenever an API answers `EMAIL_NOT_VERIFIED`.
- [x] **S-02 (M) D-auth emails fail in local development.** `D-auth/utils/email.js` has no development fallback, so without SMTP the verification and reset codes are lost. Fix: in non-production, log the email to the console when SMTP is not configured.
- [x] **S-03 (H) Instructors land on a 404 after sign-in.** `web/src/app/login/page.tsx` and instructor settings send instructors to `/instructor/courses`, which has no page. Fix: add an instructor "My courses" page that lists `GET /api/courses/instructor/mine` with edit, publish state and a "New course" button.
- [x] **S-04 (M) Student profile save fails silently.** `web/src/app/settings/student/page.tsx` sends `phone`, which is not a column of `users`, so `PATCH /api/users/me` throws 500, and the page shows "saved" because it never checks `res.ok`. The instructor settings saves ignore `res.ok` too. Fix: the API ignores fields that have no column (phone is kept on the instructor profile), and every save checks the response.
- [x] **S-05 (L) Failed Google sign-in shows no message.** `/oauth-success` redirects to `/login?error=oauth_failed`, which the login page ignores. Fix: show the error.
- [x] **S-06 (L) Mobile sign-up opens two sessions.** `mobile/lib/providers/auth_provider.dart` discards the tokens that `/auth/register` returns and logs in again. Fix: use the register response.
- [x] **S-07 (L) Mobile password minimum is 6, the server's is 8.** `register_screen.dart`. Fix: 8.
- [x] **S-08 (M) A brief server error on refresh logs the mobile user out.** `auth_provider.dart` `initAuth` wipes tokens after any failure. Fix: wipe only when the session is really invalid.
- [x] **S-09 (M) Mobile has no forgot-password, change-password or profile edit; several Profile tiles do nothing.** `profile_screen.dart` tiles KYC, Account Role, Language, Email verification, Help & Support, About are `onTap: () {}`. Fix: forgot/change password screens, edit name, language picker (`PATCH /api/users/me/preferences`), KYC status, About; remove tiles with nothing behind them.
- [x] **S-10 (M) Mobile can't complete privacy onboarding.** Older and social accounts get 403 `PRIVACY_ONBOARDING_REQUIRED`; mobile only opens the website. Fix: a native form calling `POST /api/privacy/onboarding`, shown from the privacy screen and on that error.
- [x] **S-11 (L) D-auth Microsoft and Apple plugins are not mounted.** They exist in `D-auth/plugins` but `backend/src/main.ts` mounts only Google and Facebook. Fix: both rewritten as direct OpenID Connect flows (the Passport strategies could not work: no email from Microsoft personal accounts, Apple callback body never read under Express 5, ID token never verified); mounted when their settings exist; `GET /auth/providers` tells the web and mobile sign-in screens which buttons to show. Credentials still needed: see `docs/SIGN_IN_SETUP.md`.

## 2. Courses, catalogue and buying

- [x] **C-01 (H) Paid lesson links are public.** `@Public GET /api/courses/:id/sections` returns full lesson rows (`external_url`, `video_key`, `embed_code`, YouTube id) for every course, without a purchase check. Fix: return only outline fields.
- [x] **C-02 (M) Draft and archived courses are public and can be bought.** `courses.service.ts findOne` serves any status; `initiateCoursePayment` and `enrollFree` don't require `published`. Fix: non-owners only see published courses (owners and admins still see drafts); checkout and free enrolment require published.
- [x] **C-03 (M) Catalogue rating filter empties the catalogue.** Web sends `rating=`, the API only accepts `minRating` (400 with `forbidNonWhitelisted`); the filter is also applied after pagination on the server. Fix: send `minRating`, apply it in the database query.
- [x] **C-04 (M) Wishlist "Remove" does nothing on web and mobile.** Both send `DELETE /api/courses/:id/wishlist`; only `POST` (toggle) exists. Fix: add a `DELETE` route that removes.
- [x] **C-05 (M) Mobile explore search and category filter only see the first 20 courses.** `course_provider.dart` filters page 1 on the phone. Fix: send `search`/`category` to the API and load more pages on scroll.
- [x] **C-06 (M) Mobile course page ignores ownership.** It always shows "Buy" (the API then refuses) and opens any lesson. Fix: check `GET /api/courses/:id/check-purchase`; show "Continue learning" when owned; let non-owners open free-preview lessons only.
- [x] **C-07 (L) Mobile course rating and lesson duration always 0.** `course_model.dart` reads `avg_rating` and `duration_minutes`; the API sends `avgRating` and `duration_s`.
- [x] **C-08 (L) Mobile checkout shows a web page for free (100% coupon) and mock checkouts.** `chapa_checkout_screen.dart` ignores `enrolledDirectly`. Fix: go straight to the result screen.
- [x] **C-09 (M) Payment result page shows "success" for abandoned or refunded payments.** `web/src/app/payment-success/page.tsx` falls through to success for any unknown status. Fix: success only for `paid`.
- [x] **C-10 (L) Instructor analytics counts refunded sales.** `getInstructorAnalytics` sums every purchase. Fix: exclude revoked/refunded purchases.
- [x] **C-11 (L) Free enrolment on a revoked purchase says "already enrolled" but gives no access.** `enrollment.service.ts`. Fix: refuse with a clear message (access was revoked after a refund).
- [x] **C-12 (L) Checking ownership creates $0 purchases for admins/instructors.** `enrollment.service.ts checkOwnership` upserted a purchase on every check, inflating enrolment counts. Fix: the course's instructor and admins get a staff preview (`owned: true, staffPreview: true, purchaseId: null`) with no purchase; progress, toggle-complete and package completion answer a no-op and store nothing, so no XP, completion or certificate; free enrolment writes nothing for staff; quiz XP skips staff previews. Migration `20261221000000_staff_preview` removes existing $0 instructor/admin purchases that have no transaction or LTI seat. Web and mobile players open the course for staff without a purchase.

## 3. Course building (instructors)

- [x] **I-01 (H) Editing a lesson fails.** `lessons.service.ts updateLesson` passes the DTO straight to Prisma; `youtube_url` is not a column (500), a new video URL is never processed, admins get 403. Fix: map fields explicitly, reuse the add-lesson video processing, allow admins.
- [x] **I-02 (M) Lessons can't be edited in the web editor.** Only add and delete exist. Fix: an edit form per lesson (title, type, URL, text, free preview, duration).
- [x] **I-03 (M) Course editor sends values the API rejects.** Lesson type `external` (API calls it `link`), material type `video` (not in the enum), and a call to a non-existent `POST /courses/:id/archive`. Fix: map `external` to `link`, drop the `video` material option, remove the archive call.
- [x] **I-04 (M) New-course wizard hides failures.** `instructor/courses/new/page.tsx` ignores failed section, lesson and material requests. Fix: collect and show failures.
- [x] **I-05 (M) Uploaded video lessons can't be made.** "Direct uploaded video" asks for an S3 key and the upload URL route refuses video files. Fix: allow `video/mp4`, `video/webm`, `video/quicktime` into the private bucket and upload from the editor; the key is set automatically.
- [x] **I-06 (L) A lesson can be added to another course's section; admins can't add sections or delete lessons.** `lessons.service.ts`. Fix: check the section's course; allow admins.
- [x] **I-07 (M) Material and KYC file keys are not checked for ownership.** An instructor could attach another user's private key and get a signed link to it. Fix: keys must start with `<folder>/<callerUserId>/`.
- [x] **I-08 (L) Thumbnail upload uses the wrong environment variable.** `getThumbnailUploadUrl` reads `NEXT_PUBLIC_R2_PUBLIC_DOMAIN`. Fix: use `R2_PUBLIC_DOMAIN` like storage does.

## 4. Lessons and learning

- [x] **L-01 (H) Mobile lesson progress and "Mark done" always fail.** The player sends `{time_seconds, duration_seconds}` and `{is_completed}`; the API needs `{purchaseId, watchedSeconds, totalSeconds}` and `{purchaseId}`. Courses never complete on mobile and certificates can't be claimed. Fix: load `GET /api/courses/:id/progress` on open and send the right bodies.
- [x] **L-02 (H) Mobile videos never play.** The model reads `youtube_url`/`video_url`, which the API never sends; mobile never calls `GET /api/courses/lessons/:id/video-url`; course detail is fetched without auth so media fields are hidden. Fix: ask for the lesson URL per lesson and play YouTube in the player, other videos/PDF/audio/links by opening the signed URL; show text lessons' content.
- [x] **L-03 (L) Mobile opens the player with a fake lesson for empty courses.** `my_courses_screen.dart`. Fix: empty state.
- [x] **L-04 (L) Mobile shows a Quiz tab on every lesson and ignores locked lessons.** Fix: show the tab only when the lesson has a quiz; mark locked lessons from `lockedLessonIds`.
- [x] **L-05 (M) My Learning progress always 0% on mobile.** `EnrolledCourseModel` reads `progress`/`completed`; the API sends `completion_pct`/`completed_at`.
- [x] **L-06 (M) Lesson Q&A has no screen.** The API has questions, answers, accept and upvote. Fix: a Q&A tab on the web learn page.
- [x] **L-07 (L) Unlimited upvotes per user on Q&A questions.** Fix: one vote per user (toggle).
- [x] **L-08 (M) Video "signed" links are never verified and leak the user id to YouTube.** `lessons.service.ts` appends a base64 token with user id and IP to third-party URLs. Fix: don't append it to third-party URLs.
- [x] **L-09 (L) Quiz endpoint ignores the lesson gate.** `getQuizForLesson`. Fix: apply the same lock check as the lesson.
- [x] **L-10 (M) Mobile has no certificates screen.** Fix: "My certificates" (list, open/download PDF link, verify link). The PDF opens in the browser through a five-minute signed link (`GET /api/certificates/:number/download-link`).

## 5. Tutoring sessions (bookings)

- [x] **B-01 (H) Students set their own session price.** `bookings.service.ts requestBooking` takes `session_type` from the student, which picks a 0.4–1.0 price multiplier and raises slot capacity. Fix: the instructor sets the type and capacity when creating the slot; the price is rate × slot length × the type's multiplier, decided on the server.
- [x] **B-02 (H) Sessions never complete, so instructor earnings are never released.** Only an admin route completes a booking. Fix: a scheduled job completes confirmed bookings a set time after the slot ends when nothing is flagged or disputed.
- [x] **B-03 (H) Mobile tutor booking always shows no slots.** Wrong path `/api/bookings/instructor/:id/slots`; the route is `/api/bookings/slots/instructor/:id`.
- [x] **B-04 (H) Web instructor's own slots never load; Delete is fake.** The list uses plain `fetch` (no session); `DELETE /api/bookings/slots/:id` doesn't exist and its 404 is treated as success. Fix: authenticated fetch; add the delete route for unbooked slots; check responses.
- [x] **B-05 (H) Web instructor "Cancel booking" does nothing but shows cancelled.** It calls a non-existent `PATCH /cancel`. Fix: call `PATCH /api/bookings/:id/reject` and check the result.
- [x] **B-06 (H) Web "My courses" never shows sessions.** Calls `/api/bookings/my-bookings` (real: `/mine`) and reads `scheduled_at` (real: `slot.starts_at`).
- [x] **B-07 (M) Unverified instructors can sell sessions.** `createSlot` checks only `is_active`; auto-created profiles are active. Fix: require approved KYC to publish slots and accept bookings.
- [x] **B-08 (M) Reminders still go out for cancelled sessions.** Reminder jobs have no id and are never removed. Fix: fixed job ids, removed on cancel, reject and no-show.
- [x] **B-09 (M) No-show has no state guard or money handling.** `markNoShow`. Fix: only from confirmed; refund the student through settlement.
- [x] **B-10 (M) Booking lists leak private profile data.** Student bookings include the instructor's whole user row (email); instructor bookings include the whole student row. Fix: public selects.
- [x] **B-11 (M) Mobile booking options and prices differ from the server.** Mobile offers "Group Study" and "Consultation"; the server knows `1-on-1`, `1-on-many`, `group-class`. Fixed with B-01: mobile shows the slot's type and the server's price.
- [x] **B-12 (M) Mobile instructors can't confirm or reject bookings; students can't cancel; some statuses show wrong.** `sessions_screen.dart`. Fix: role actions and every status.
- [x] **B-13 (L) Web: student booking cancel has no button; instructor bookings page misses statuses; "Book a session" from an instructor profile loses the instructor; slot fetch on a bad id is a 500.** Fix each.
- [x] **B-14 (L) Teams meeting links parsed with the Google regex.** `confirmBooking`. Fix: platform-specific parsing.

## 6. Help requests

- [x] **H-01 (H) Mobile "Pay & lock escrow" sends the request id as a bid id.** `help_request_detail_screen.dart`. Fix: start help-session checkout.
- [x] **H-02 (H) Mobile helpers can't report a session complete,** so students never get Release/Dispute. Fix: "Mark complete" with hours.
- [x] **H-03 (M) Web students can't confirm or dispute a completed help session, cancel a request, or withdraw a bid; the helper pages aren't linked.** Fix: actions on "My requests" and "My bids", and links in the navigation.
- [x] **H-04 (M) Meeting link can be set in any state,** including before payment, which then blocks checkout. Fix: only paid/scheduled/in-progress sessions.
- [x] **H-05 (M) Accepting a bid can race, and a failed checkout leaves the request stuck.** Fix: conditional update in a transaction; reopen on failure.
- [x] **H-06 (M) An abandoned help-session checkout strands the request** (`in_progress` with other bids rejected). Fix: the request is closed with the session, so the student can post it again. **Default:** closed rather than reopened, because a request holds one session and a late payment must still find it. A failed checkout start puts the request and bids back as they were.
- [x] **H-07 (M) Admins can't resolve disputed help sessions.** `forceCompleteSession` has no route. Fix: `POST /api/help-requests/admin/sessions/:id/resolve` with `release` or `refund` (audited); the admin screen is A-06.
- [x] **H-08 (L) Mobile help screens swallow the server's error message; "Set meeting link" shows for any instructor.** Fix: show the message; show the action only to the session's helper.

## 7. Instructor money (payouts)

- [x] **P-01 (H) Web payout requests always 404.** Earnings and payouts pages POST `/request-payout`; the route is `/payout-request`. The earnings page also lacks the new-destination code step. Fix: correct path; earnings page uses the same code step.
- [x] **P-02 (H) Mobile payouts dead-end.** No handling of 428 `DESTINATION_CONFIRMATION_REQUIRED` and no way to satisfy `MFA_REQUIRED`. Fix: code step; clear message to set up two-step sign-in on the web.
- [x] **P-03 (M) Admin can't see where to send a payout.** The UI never calls the audited reveal route and only offers paid/failed. Fix: "Show destination" and the decision route with processing/paid/rejected/failed.
- [x] **P-04 (L) Payout and new-booking emails use the wrong job names.** `'booking_new'` literal; `JOB_PAYOUT_PROCESSED` never produced. Fix: constants and producer.

## 8. Reviews

- [x] **R-01 (H) Anyone can post a "verified" review on any course through the instructor review route.** `users.service.ts createInstructorReview`. Fix: require a purchase of that course and that the course belongs to the instructor.
- [x] **R-02 (H) Instructor responses never work.** The controller passes the user id where the service compares the instructor profile id. Fix: resolve the profile.
- [x] **R-03 (M) Session reviews allowed before the session happened.** Fix: require completed.
- [x] **R-04 (M) Review errors come back as 500.** The services turn their own 403/404 into generic errors; `updateReview` skips rating checks. Fix: rethrow HTTP errors; validate the rating.
- [x] **R-05 (M) Web course review form fails silently.** The API answers 201 `{success:false}`; the form only checks `res.ok`. Fix: API answers 400; form shows the errors.
- [x] **R-06 (L) Helpful vote on a missing review is a 500; reports can be duplicated.** Fix.
- [x] **R-07 (M) Mobile has no reviews.** Fix: show course reviews on the course page and let owners write one.

## 9. Admin

- [x] **A-01 (M) CSV export always fails.** The admin helper parses the CSV as JSON. Fix: read text, escape CSV fields on the server.
- [x] **A-02 (M) Users tab is read-only.** Fix: role, suspend/reactivate, verify email.
- [x] **A-03 (M) Deleting a course with buyers or reviews fails (500).** Fix: archive instead when it has purchases.
- [x] **A-04 (M) Admin publish skips the normal publish path** (versions, checks, cache). Fix: use the course service publish.
- [x] **A-05 (M) Two inconsistent KYC approval routes; approval demotes an admin applicant.** Fix: the users route delegates to the admin service; keep `admin`.
- [x] **A-06 (M) No admin screens for refunds, review reports, booking complete/no-show and help disputes.** Fix: add tabs for these.
- [x] **A-07 (L) Queue status and retry cover only 3 of 6 queues; category create/update take untyped bodies.** Fix.

## 10. Platform and security

- [x] **X-01 (H) Zoom/Google account linking can be forged (CSRF).** The OAuth `state` is unsigned JSON with the instructor id. Fix: HMAC-signed state with expiry.
- [x] **X-02 (M) Server upload accepts any file type into the public bucket (stored XSS).** `POST /api/storage/upload`; `folder` is free text; missing `fileName` is a 500. Fix: allow-lists and folder enum.
- [x] **X-03 (M) Demo resources are inserted at every boot, in production too, with `#` links; R2 downloads don't work.** Fix: no boot seed; presign R2 keys on download.
- [x] **X-04 (M) Failed emails are never retried.** `notifications.service.ts sendEmail` swallows errors in the queued path. Fix: rethrow there.
- [x] **X-05 (L) Emails that are never sent:** welcome, course published, bid accepted, booking rejected/cancelled. Fix: send them from the right places.
- [x] **X-06 (M) Release Android build can't reach the internet.** Main `AndroidManifest.xml` lacks `INTERNET`; `<queries>` lacks https VIEW so links don't open on Android 11+. Fix both.
- [x] **X-07 (L) Leaderboard is public in the web navigation but needs sign-in.** Fix: make it public (names and XP only).
- [x] **X-08 (L) Placeholder content on web:** newsletter form does nothing, hard-coded home stats, footer `#` links, settings fields saved only in the browser, stray `console.log`. Fix: remove or wire.
- [x] **X-09 (L) Dead web API client functions with wrong paths** (`web/src/lib/api.ts`). Fix: correct or delete.
- [x] **X-10 (L) Gamification:** `speed_learner` badge never awarded, streak days mix time zones. Fix.
- [x] **X-11 (L) Default `FRONTEND_URL` differs across files.** Fix: one default.
- [x] **X-12 (M) Mobile tests are a smoke test only.** Fix: unit tests for JSON mapping and the new flows.

## 11. Follow-up check: buying, access, progress, quizzes, leaderboard

- [x] **F-01 (M) Buyers of an archived course got a 404 on web.** Course and learn pages now load with the signed-in session.
- [x] **F-02 (M) Reading lessons with no link never completed on web; "Mark complete" showed on video lessons and failed silently.** Fixed; errors show.
- [x] **F-03 (L) No resume position on web or mobile.** Video lessons start where the learner stopped.
- [x] **F-04 (L) Web lock icons stayed stale after passing a gating quiz.** Progress reloads after each graded attempt.
- [x] **F-05 (H) XP depended on the apps calling the award route; mobile never did, and course, check-in and session XP were never sent.** The server now awards XP for lessons, courses, quizzes, confirmed sessions and the daily check-in, under a per-learner lock so nothing is awarded twice.
- [x] **F-06 (L) Streaks showed old values after a missed day; the web leaderboard read fields the server doesn't send.** Live streak in stats and leaderboard; leaderboard uses `rank`.
- [x] **F-07 (M) Free-preview lessons opened even when unpublished or in a draft course.** Previews need a published lesson in a published course.
- [x] **F-08 (M) Chapa's GET callback hit a POST-only route.** A GET handler now asks Chapa for the payment's real status.
- [x] **F-09 (M) Mobile: no coupon field, own progress percentage, "0 allowed" for unlimited quiz attempts, wrong level bar.** Fixed.

## Needs Dawit

Things this audit found that need a decision, credentials or a legal step from you. Nothing here blocks the rest.

- **Microsoft and Apple sign-in (S-11):** ready; set the credentials as described in `docs/SIGN_IN_SETUP.md`.
- **Google Meet session monitoring (open):** Zoom works. Meet needs a Google Workspace account whose admin allows the Reports API (Meet activity) and Calendar API; an OAuth client in Google Cloud (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_MEET_REDIRECT_URI`); a secret for the calendar watch channel (`GOOGLE_WEBHOOK_CHANNEL_TOKEN`) and a public HTTPS address for `POST /api/webhooks/google` on a domain verified in Google Search Console. With those, the job that polls the Meet activity report after each session (`onGoogleSessionPolled` exists but nothing schedules it yet) and the watch-channel registration still have to be written.
- **Admin alerts for flagged sessions (done):** a session flagged `no_start` or `early_end` (its payout is held) emails the admins through the notifications queue and adds an entry to each admin's in-app inbox. **Default:** when `ADMIN_ALERT_EMAIL` is unset, every active user with role `admin` is emailed. Set `ADMIN_ALERT_EMAIL` (comma-separated allowed) to send to those addresses instead; the inbox entries always go to every admin.
- **Video transcoding (HLS) (open):** planned for phase 9; uploaded videos play as the original file until then. Needs a decision on where transcoding runs (a worker with `ffmpeg` and enough CPU, or a managed service such as AWS MediaConvert with its role and region), storage for the HLS output in the R2 bucket with CDN signed URLs, and the real work in `transcoding.processor.ts` (today a stub that only logs; nothing queues jobs yet).
- **Notifications inbox (done):** `Notification` table and routes for the signed-in user's own entries (`GET /api/notifications?page=`, 30 a page with the unread count; `GET /api/notifications/unread-count`; `PATCH /api/notifications/:id/read`; `POST /api/notifications/read-all`). Entries are written next to the existing emails: booking requested, confirmed, declined and cancelled; help bid accepted; payment received; course published; payout sent or not sent; admin refunds; admin session alerts. Web: a bell with the unread count in the navbar (polled every 60 seconds while the tab is visible) and a `/notifications` page; mobile: Profile → Notifications. **Default:** in-app only, no settings; nothing to configure.
- **Push notifications (open):** needs a Firebase project with Cloud Messaging: the service-account JSON for the server (e.g. `FCM_SERVICE_ACCOUNT_JSON`), `google-services.json` (Android) and `GoogleService-Info.plist` plus an APNs key (iOS) for the app. Then a device-token table, the `firebase_messaging` package in the app, and a send step next to each inbox write.
- **Newsletter (done):** a sign-up form above the home page footer (with a consent line linking to the Privacy Policy), `POST /api/newsletter/subscribe` (rate-limited; the same answer whether or not the address is already on the list), `POST /api/newsletter/unsubscribe?token=` behind a button on `/newsletter/unsubscribe` (also accepts one-click unsubscribe, RFC 8058), and **Export newsletter list** (CSV with each person's unsubscribe link) on the admin page's Users tab (`GET /api/admin/newsletter/export`, audited). Account deletion removes the address; the data export includes it. **Default:** `NEWSLETTER_PROVIDER=none`: subscribers are kept in our own database (`newsletter_subscribers`), single opt-in with the consent time stored, and no email is sent by the platform; send the newsletter with any mailing tool from the export. Another provider would be a new value of `NEWSLETTER_PROVIDER` and a small sync step.
- **Session auto-complete delay (B-02):** **Default:** 24 hours after the slot ends, unless flagged or disputed. Change `BOOKING_AUTO_COMPLETE_HOURS`.
- **Session prices (B-01):** **Default:** multipliers 1.0 (1-on-1), 0.6 (1-on-many, per student), 0.4 (group class, per student), as already in the code, now chosen by the instructor per slot.
- **No-show policy (B-09):** **Default:** an instructor no-show refunds the student in full.
