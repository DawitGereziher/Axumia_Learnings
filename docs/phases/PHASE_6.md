# Phase 6 — Accessibility and localisation

Findings: X-01…X-05, N-01…N-06 in `docs/GAP_ANALYSIS.md`. Target: WCAG 2.2 level AA (and EN 301 549, which points to it), with every learner-facing screen translatable, right-to-left ready and shown in the learner's own language, time zone and calendar.

## 1. What the code did before

- **Languages (N-01…N-03, N-05):** one 720-line `web/src/lib/translations.ts` object read through `useLanguage().t`. 13 of 42 pages used it; the rest were hard-coded English. Afaan Oromoo, Tigrinya, Arabic, French, Spanish and German had 15–45 strings each. The choice lived in `localStorage`, so the server always rendered `<html lang="am">`, even for English, and never `dir="rtl"`. There were no plural rules, no language-specific web addresses and no `hreflang`. The mobile app had no localisation.
- **Dates and numbers (N-04, N-06):** `toLocaleDateString()` and string concatenation in many places. Times used the browser's zone, with no stored user zone for reminders. There was no Ethiopian calendar.
- **Accessibility (X-01…X-05):** no automated checks and no audit. There was no skip link, the focus outline was removed in places, and animations ignored `prefers-reduced-motion`. Contrast of the muted text colour was not checked. Video lessons could be published with no captions or transcript, and the custom YouTube player had no captions of its own. Mobile semantics and text scaling were untested.

## 2. Standards used

| Area | Standard |
|---|---|
| Accessibility | WCAG 2.2 AA (W3C Recommendation, Oct 2023); EN 301 549 v3.2.1; WAI-ARIA 1.2 and the ARIA Authoring Practices for menus, tabs and dialogs |
| Captions | W3C WebVTT; WCAG 1.2.2 captions, 1.2.3/1.2.5 audio description or transcript, 1.2.1 transcript for audio-only |
| Messages | ICU MessageFormat (plural, select, number and date arguments); Unicode CLDR plural rules |
| Language tags | BCP 47; HTML `lang` and `dir`; W3C "Structural markup and right-to-left text in HTML" |
| Search | Google `hreflang` alternates with `x-default` |
| Time | IANA time zone database; ECMA-402 `Intl.DateTimeFormat` with the `ethiopic` calendar |
| Mobile | Flutter localisation (`flutter_localizations`, ARB files); Material semantics and text scaling |

## 3. Design

### 3.1 Preferences on the account (N-06, N-04)

`users` gains `locale` (BCP 47, one of the supported languages, null = follow the browser), `time_zone` (IANA name, null = follow the device) and `calendar` (`gregory` or `ethiopic`). `PATCH /api/users/me/preferences` validates them against the supported list and `Intl.supportedValuesOf('timeZone')`. The web sets the language cookie from the account at sign-in, and saves a change of language back to the account.

### 3.2 Captions and transcripts (X-02)

A new `lesson_text_tracks` table holds WebVTT captions, subtitles, descriptions and plain transcripts per lesson and language. Instructors upload `.vtt` or `.srt` (SubRip is converted to WebVTT); the server parses every cue, rejects files with no cues, bad timings or overlong text, and stores the normalised WebVTT. Learners with access to the lesson read tracks from `GET /api/courses/lessons/:id/tracks` and `…/tracks/:trackId`.

Publishing a course now requires, for every published video or YouTube lesson, at least one captions track, and for every audio lesson a transcript. Courses already published stay published; the rule applies when they are published again.

The web video player shows captions with a native `<track>` for uploaded video. For YouTube it draws Axumia's own captions over the player, synced to the player's clock, because YouTube cannot load an outside track. A transcript panel lists every cue and jumps to its time.

### 3.3 Messages (N-01…N-03)

`next-intl` replaces the hand-made context. Messages move to `web/messages/<locale>.json` in ICU format; a missing key in another language falls back to English one key at a time, so a half-translated language never shows a raw key. A test fails CI when a catalogue has keys that English lacks or a message that does not parse.

The language comes from, in order: a language prefix in the address (`/am/courses`), the `NEXT_LOCALE` cookie, then the browser's `Accept-Language`, then English. The proxy rewrites prefixed addresses to the same pages, so no page moves. The server renders the right `lang` and `dir`. Public pages list `hreflang` alternates for every language plus `x-default`.

All shared chrome and every learner journey (home, sign-in, sign-up, password reset, course list, course page, the learning page, quizzes, my courses, dashboard, settings, certificates, payment results, LMS pages) move to the catalogue. Instructor and admin pages follow in the same way.

### 3.4 Right-to-left (N-02)

Arabic renders with `dir="rtl"`. Inline styles and global CSS move from left/right to logical properties (`marginInlineStart`, `insetInlineEnd`, `textAlign: 'start'`), and direction-bearing icons flip.

### 3.5 Dates, numbers and the Ethiopian calendar (N-04, N-06)

One formatter (`useDates`, `formatMoney`) builds on `Intl` with the user's language, time zone and calendar. Money keeps ISO 4217 codes (ETB today, more in phase 9).

### 3.6 Accessibility (X-01, X-03, X-04)

- A skip link to `<main id="main">`, landmarks on every page, a visible `:focus-visible` outline everywhere.
- `prefers-reduced-motion` turns off animations and smooth scrolling.
- Colour tokens re-checked to at least 4.5:1 for text and 3:1 for controls in both themes.
- Form fields get real labels and error messages tied to their field with `aria-describedby`; the language menu, navigation menus and dialogs follow the ARIA patterns (Escape, focus return, `aria-expanded`).
- Anything that can be dragged also has buttons (WCAG 2.5.7).
- `@axe-core/playwright` runs the public pages in CI against WCAG 2.0–2.2 A and AA rules, with the API answered by fixtures so the check needs no backend.

### 3.7 Mobile (N-05, X-05)

ARB files in `mobile/lib/l10n/` (English and Amharic to start) loaded by a small `AppLocalizations` delegate with `flutter_localizations`; the language follows the account, then the device. Icon-only buttons get `Semantics`/`tooltip` labels, and fixed heights that clip text at 200 % scaling are removed.

## 4. Data model changes (one migration)

- `users.locale varchar(16) null`, `users.time_zone varchar(64) null`, `users.calendar varchar(16) not null default 'gregory'` with a CHECK.
- `lesson_text_tracks` (id, lesson_id → course_lessons on delete cascade, kind with a CHECK, language, label, is_default, body, cue_count, created_by, timestamps), unique on (lesson_id, kind, language).

Rollback: drop the table and the three columns; nothing else reads them.

## 5. Tests

- Unit: WebVTT/SubRip parsing and limits, preference validation, publish rule.
- Database: tracks upload, access and publish rule against Postgres.
- Web: catalogue parity and ICU parse check (Node test runner); axe checks with Playwright in CI.
- Mobile: `flutter analyze` in CI.

## 6. Out of scope here

- Professional translation of every language. English is complete; the other languages show what exists today and fall back to English per message. Translators can work from the JSON and ARB files.
- Translated emails from D-auth (phase 7 touches its templates).
- A manual audit with screen readers by people who use them (owner action, below).

## 7. What was implemented

**Account preferences.** `users.locale`, `users.time_zone` and `users.calendar` (Gregorian or
Ethiopian), read and changed with `GET` and `PATCH /api/users/me/preferences`. The web app keeps
them in the `NEXT_LOCALE`, `axumia_tz` and `axumia_cal` cookies so the server renders in the right
language, zone and calendar, and keeps the account and the browser in step after sign-in.

**Captions and transcripts.** `lesson_text_tracks` holds captions, subtitles, audio descriptions and
transcripts per lesson and language. WebVTT and SubRip files are parsed, limited (size, cue count,
cue length, times) and stored as cues; `GET …/tracks/:id/vtt` serves clean WebVTT for `<track>`.
A course can't be published while a video lesson lacks captions or an audio lesson lacks a
transcript (`MEDIA_ALTERNATIVES_MISSING`, with the lessons listed). Instructors add and remove
tracks from each lesson on the course page; the publish error links straight to the lessons that
need them. Learners get the tracks on native video, a caption overlay on YouTube lessons and a
transcript panel that follows playback and seeks on click.

**Messages.** next-intl with ICU MessageFormat. Every page and component reads its text from
`web/messages/<locale>.json` (about 2,000 messages); a message a language lacks falls back to
English one key at a time. `npm run i18n:check` (in CI) parses every message in every language,
checks that translated messages use the same arguments and tags as English, and that every key the
code uses exists. Languages: English complete; Amharic about 250 messages; Afaan Oromoo, Tigrinya,
Arabic, French, Spanish and German about 80 each.

**Addresses and `lang`.** `/am/…`, `/ar/…` and so on choose the language; without a prefix the
cookie, then `Accept-Language`, decide. `<html lang dir>` follows the language, Arabic is laid out
right to left (logical CSS properties, mirrored arrows), and public pages list `hreflang`
alternates with `x-default` when `NEXT_PUBLIC_SITE_URL` is set.

**Dates, numbers and money.** Dates and times go through `Intl` in the reader's time zone and
calendar (the Ethiopian calendar via `ethiopic`); ETB amounts, counts and file sizes use the
language's number formats. A Language and region tab in settings sets language, time zone and
calendar, with a live preview.

**Accessibility.** A skip link and landmarks on every page; a visible focus outline; reduced motion
honoured; low-contrast colours raised to at least 4.5:1; about 190 form fields tied to their
labels; error and status messages announced; icon-only buttons named; rating stars labelled one by
one; clickable cards, upload drop zones and document thumbnails usable by keyboard; nine pop-up
windows given the dialog role, focus moved in and kept inside, Escape to close and focus returned;
the learning page's tabs follow the WAI-ARIA tabs pattern and auto-advance can be cancelled. There
was no drag-only interaction left to replace (X-04): uploads can be dropped or chosen.

**Automated checks.** `npm run test:a11y` (Playwright with axe-core) runs the public pages in
English, Amharic and Arabic against WCAG 2.0, 2.1 and 2.2 A and AA rules, and checks `lang` and
`dir`, the skip link, `hreflang` and reduced motion. It runs in CI against a small fixture API, so
it needs no backend. It could not be run in the build workspace, which has no browser, so its first
run is on GitHub.

**Mobile.** `lib/l10n/app_en.arb` and `app_am.arb` are the source; `tool/gen_l10n.py` builds
`AppLocalizations` with an English fallback per key, and CI checks it is up to date. The app
follows the account's language, then the device's, and loads Flutter's own Material and Cupertino
translations (`flutter_localizations`, part of the Flutter SDK). The bottom navigation and sign-in
screens are translated, and every icon-only button has a spoken name.

**Tests.** Unit: WebVTT and SubRip parsing and limits, preference validation, the publish rule.
Database: track upload, access and the publish rule against Postgres. Web: the message check and
the axe checks above.

## 8. Still open

* Most mobile screens beyond navigation and sign-in still have English text in the code; they
  move to the ARB files the same way.
* Text at 200 % size on mobile has not been checked on a device (X-05).
* The axe checks cover public pages; signed-in pages need a test account in the fixture API.

## 9. Owner actions

* Have native speakers translate and review the language files, starting with Amharic
  (`web/messages/am.json`, `mobile/lib/l10n/app_am.arb`). The strings I added in Amharic should be
  reviewed too.
* Arrange a manual check with screen reader users (NVDA or JAWS on Windows, VoiceOver on iPhone,
  TalkBack on Android) of sign-in, the catalogue, buying a course and the learning page.
* Set `SITE_URL` in production so search engines get the language alternates (docs/SEO.md; `NEXT_PUBLIC_SITE_URL` still works).
* Add terms of service, privacy and accessibility statement pages; EN 301 549 and the EU
  Accessibility Act expect an accessibility statement with a contact for problems.
* D-auth emails are still English only; phase 7 moves them to templates per language.
* Ask instructors to add captions to existing video lessons: a course that is already published
  stays published, but can't be published again until each video has captions.
