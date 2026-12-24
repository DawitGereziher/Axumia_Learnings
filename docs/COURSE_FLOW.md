# Course creation and course pages

How an instructor builds a course, how admins keep the catalogue in order, and how visitors
and learners see a course. Written 2026-12-24 after reading the server, web and mobile code
on `phase-7/privacy-data-protection`. No browser could run in the review environment, so the
screens were judged from their code, not from screenshots.

## 1. What existed

**Server** (`backend/src/courses`). Statuses `draft | published | archived`. An approved
instructor (or an admin) creates a draft, adds sections, lessons and materials one call at a
time, and publishes with `POST /courses/:id/publish`, which checks title, description, one
visible lesson and captions for every video (X-02). `DELETE /courses/:id` archives. Admins
change status from the admin panel. Every curriculum change to a live course records a new
course version (L-06).

**Web.** `/instructor/courses/new` was a five-step wizard that kept everything in the browser
and sent it all at the end. `/instructor/courses/[id]` was a long single page with a details
form, a sections list, an "add lesson" form and a flat lesson list. `/courses/[slug]` is the
public page; `/courses/[slug]/learn` is the player.

**Mobile.** Learners only: the course page, the player and My courses. No authoring.

## 2. Problems found

### Instructor
1. **The wizard filled the course with sample content.** A new course started with a sample
   section, a sample lesson pointing at a public music video, sample tags
   (`python, web, programming`) and two generic objectives. An instructor who didn't clear
   them published them.
2. **"Publish" in the wizard could never work with a video lesson.** Captions can only be
   added in the editor, and publishing requires them, so every wizard publish with a video
   failed and dropped the instructor in the editor with an error.
3. **Work could be lost or duplicated.** Nothing was saved until the last step. Closing the
   tab lost it, and pressing "Save draft" twice made two courses.
4. **Fields set in the wizard couldn't be changed later.** The editor had no category,
   language, tags, objectives or requirements fields.
5. **Lesson order wasn't kept.** Lessons and sections added in the editor all got position 1,
   so their order on the course page depended on the database. There was no way to reorder,
   to rename a section, or to see lessons grouped under their sections while editing.
6. **"Unpublish" archived the course.** The button called the archive route, and an archived
   course had no way back.
7. **Duration was invented.** The wizard filled every lesson with 300 or 600 seconds unless the
   instructor changed it, so lesson lengths on the course page were usually wrong. Length is
   now optional, entered in minutes and seconds, and left empty unless the instructor gives it.
8. **Lessons added to a live course went live at once**, including videos without captions,
   which skipped the publish rule. Deleting lessons could leave a live course empty.
9. **Amharic titles made broken links.** The link (slug) kept only Latin letters, so an
   Amharic title became `-k3x9a1`.
10. **Loose input.** Level, language and tags were free text (the wizard sent `all-levels`,
    which the catalogue filter never matches; tags kept capitals that search never matches),
    and the thumbnail could be any address.
11. **No clear "what's missing" view.** Publish errors came one at a time.
12. Step names in the wizard and several labels were English only.

### Admin
13. Taking a course down gave the instructor no notice and no reason.
14. There is no review before publishing: an approved instructor publishes straight away.
    This is kept (see §4), with the instructor told when an admin takes a course down.

### Visitor and learner
15. **Draft and archived courses looked live** to the instructor and to buyers. Nothing said
    "draft, only you can see this" or "no longer sold, you keep access".
16. **"Preview this course" opened a locked lesson** when no lesson was a free preview (it fell
    back to the first lesson), which then said "enrol to unlock".
17. The outline route `GET /courses/:id/sections` answered for drafts too, so anyone with the
    id could read a draft's lesson titles.
18. The catalogue's language filter offered only Amharic and English, though courses can be in
    Afaan Oromo and Tigrinya.
19. **A paid reading lesson's text was public.** A reading lesson keeps its text in its
    description, and the course page sent every lesson's description to every visitor.
20. **Lessons outside a section disappeared** from the course page once the course had any
    section, though the player still listed them.
21. **The course page didn't fit a phone.** It kept two columns (content and a 360-pixel price
    card) at every width, and the price card was pulled up over the banner.
22. **Mobile course page**: no "what you'll learn" or requirements, no archived notice, and
    several English-only labels ("Course not found", "Buy Course", "Total Price").

## 3. The new flow

### Instructor
1. **Start.** "New course" asks only for the title, the teaching language, the category and
   the level, and saves a draft on the server straight away. The instructor lands in the
   editor. The button can't be pressed twice.
2. **Edit, in four parts** on one page, each saved on its own:
   - **Details**: title, description, category, level, language, tags, what learners will
     learn, requirements, estimated hours, thumbnail.
   - **Curriculum**: sections with their lessons under them. Add a lesson inside a section,
     rename a section, move sections and lessons up and down with buttons (keyboard and screen
     reader friendly, no dragging, WCAG 2.5.7), move a lesson to another section. Each lesson
     keeps its edit, captions, materials, quiz and package tools.
   - **Pricing**: free or a price in ETB.
   - **Publish**: a checklist from the server, the same one the publish route enforces.
3. **Publish checklist.** Required: title, a description, a category, at least one visible
   lesson, every visible lesson has its content (video, link, file or text), captions for every
   video and a transcript for every audio lesson, and an approved instructor profile.
   Recommended (shown, not enforced): a thumbnail, at least one learning objective, a
   description of at least 100 characters, a free preview lesson on a paid course, and no
   empty sections. Each failing item links to the place to fix it.
4. **Status actions.** Draft: Publish. Published: Unpublish (back to draft, buyers keep
   access) or Archive. Archived: Restore to draft. Each says what it does before it happens.
5. **Live courses.** A lesson added to a published course starts hidden; the instructor
   publishes it when ready, and the caption and content checks run then. The last visible
   lesson of a live course can't be hidden or deleted; the course has to be unpublished first.
6. New lessons and sections go to the end of the list.

### Admin
- Unpublish and archive take an optional reason. The instructor gets an inbox notice with it.
- Publishing stays with the instructor (approved through KYC); there is no pre-publish review
  queue.

### Visitor and learner
- Draft: "This course is a draft. Only you and admins can see it." Archived: buyers see "This
  course is no longer sold. You keep your access." The instructor sees the same notices and an
  "Open the player" link.
- "Preview this course" only shows when there is a free preview lesson.
- The outline route answers for drafts only to the instructor, admins and buyers.
- The catalogue can filter by all four teaching languages.
- A reading lesson's text goes only to people who can open the lesson.
- Lessons outside a section are listed after the sections, as "More lessons".
- Below 900 pixels the course page has one column with the price card first.
- Mobile course page shows what learners will learn and the requirements, the archived
  notice, and its labels come from the translation files.

## 4. Defaults chosen

| Choice | Default | Why |
| --- | --- | --- |
| Review before publishing | None; approved instructors publish | Instructors are already checked by KYC; a queue would need staff time. Admins can take a course down with a reason. |
| Course creation on mobile | Not added | Uploads, captions and quizzes need the web editor. |
| Link for a title with no Latin letters | `course-` and a 6-character code | Ethiopic letters in links are encoded differently by browsers and the web app; a plain link is safe everywhere. The title itself is unchanged. |
| Link after a title change | Unchanged | Shared links keep working. |
| Levels | beginner, intermediate, advanced | What the catalogue filter knows. |
| Languages | am, en, om, ti | The site's teaching languages. |
| Tags | at most 10, lower case, 30 characters each | Search matches lower-case tags. |
| Objectives, requirements | at most 12 each, 200 characters each | Fits the course page. |
| Price | 0 to 1,000,000 ETB, two decimals | |
| Description | up to 10,000 characters; 100 or more recommended | |
| Lesson added to a live course | Hidden until published | Keeps the caption rule and avoids half-made lessons going live. |

## 5. Server routes added or changed

- `GET /courses/:id/readiness`: the checklist (instructor or admin).
- `POST /courses/:id/publish`: answers `COURSE_NOT_READY` with the failing items, or
  `MEDIA_ALTERNATIVES_MISSING` when captions are the only problem (unchanged for older apps).
- `POST /courses/:id/unpublish`, `POST /courses/:id/restore`.
- `PATCH /courses/sections/:sectionId`: rename or describe a section.
- `PUT /courses/:id/curriculum/order`: the order of every section and lesson, and which
  section each lesson is in, in one call.
- `PATCH /admin/courses/:id/status` takes an optional `reason`.
- `GET /courses/:id/sections`: drafts only for the instructor, admins and buyers; the id must
  be a course id (UUID).
- `GET /courses/:slug`: a locked reading lesson comes without its text.
- Course fields are checked: level, language, price, tags, lists and thumbnail (§4). The
  contract version is now 1.3.0.

## 6. Not checked

- No browser could run where this was built, so the new screens were checked by type checks,
  the translation check and the production build, not by looking at them. The accessibility
  tests in CI cover the catalogue but not the editor or the course page.
- The mobile changes were checked only by reading them; CI runs `flutter analyze`.
- Amharic texts for the new screens were written for this change and should be read by a
  native speaker. Afaan Oromo, Tigrinya and the other languages show the new parts in English.
- The older manual scripts in `backend/test/regression` (03, 05) were already out of date with
  the caption rule and weren't changed.
