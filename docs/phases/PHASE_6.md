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
