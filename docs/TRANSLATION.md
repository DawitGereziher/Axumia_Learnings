# Translation

Platform checklist part 6. How the web and phone apps are translated, where each language
stands, and how to add or review one.

## Where each language stands (27 December 2026)

| Language | Web app | Phone app | Reviewed by a native speaker |
|---|---|---|---|
| English | Source text | Source text | n/a |
| Amharic (አማርኛ) | Complete, except the admin console | Complete | **Not yet** |
| Afaan Oromoo, Tigrinya, Arabic, French, Spanish, German | 80 of 2,466 texts (menus, home page, sign-in) | Not in the app | No |

The Amharic texts were drafted on 27 December 2026 to the glossary below. They are correct
Amharic as far as we can tell, but nobody who speaks it natively has read them in place yet, so
treat them as a first draft until that review is done.

The admin console (`pages.admin.*`) stays in English on purpose: it is used by staff only.

## How it works

* **Web:** `web/messages/{locale}.json`, one ICU message per key, loaded by next-intl. A key a
  language lacks shows in English. `web/src/i18n/locales.ts` lists the languages, and
  `completeLocales` the ones whose translation is complete.
* **Complete languages** get `hreflang` links and sitemap entries. The others are still
  selectable, but the language menu marks them "Partly translated" (in the reader's current
  language), and search engines aren't pointed at their mostly English pages.
* **Checks:** `npm run i18n:check` (in CI) parses every message, compares its arguments and tags
  with English, checks every `t('key')` in the code exists, and fails if a language in
  `completeLocales` lacks any message outside the admin console. So a new English text can't be
  merged without its Amharic.
* **Phone:** `mobile/lib/l10n/app_{locale}.arb`, built into `app_localizations.dart` by
  `python3 tool/gen_l10n.py` (CI runs it with `--check`).
* **Dates, numbers and money** are formatted per language through next-intl (`format.dateTime`,
  `{amount, number, ::currency/ETB}`), in the reader's time zone and calendar (Gregorian or
  Ethiopian, set under Settings, Language and region).
* **Emails and in-app notifications** are still written in English on the server; making them
  follow the reader's language is part of checklist part 8 (notifications).

## Adding a new English text

Add it to `web/messages/en.json` and the same key to `am.json` in the same change. Write
messages whole, with ICU plurals (`{count, plural, one {# lesson} other {# lessons}}`), never
by joining pieces of sentences in code, since word order differs between languages.

## Making another language complete

1. Translate every key of `en.json` except `pages.admin.*` (a script can list the missing ones:
   compare the flattened keys of `en.json` and the language's file).
2. Have a native speaker read it in the running app, not only in the file.
3. Add the language to `completeLocales` in `web/src/i18n/locales.ts`. From then on CI keeps it
   complete.
4. For the phone app, add `app_{locale}.arb`, run `tool/gen_l10n.py`, and add the language to
   the backend's and web's language lists if it is new.

## Reviewing the Amharic

Open the site with `/am` in front of the path (for example `/am/courses`), or pick አማርኛ in the
language menu, and go through: sign-up and sign-in, the catalogue, a course page, the learning
player and a quiz, checkout and the payment pages, My courses, certificates, settings, help
requests, tutoring bookings, and the instructor pages. Corrections go straight into
`web/messages/am.json` and `mobile/lib/l10n/app_am.arb`.

## Glossary (Amharic)

Keep these the same everywhere, so the app reads as one voice.

| English | Amharic |
|---|---|
| course | ኮርስ |
| lesson | ትምህርት |
| section (of a course) | ክፍል |
| quiz | ፈተና |
| instructor | አስተማሪ |
| tutor | አስጠኚ |
| student, learner | ተማሪ |
| session (tutoring) | ክፍለ ጊዜ |
| booking | ቀጠሮ |
| availability slot | ክፍት ጊዜ |
| help request | የእገዛ ጥያቄ |
| bid / proposal | ጨረታ / ሀሳብ |
| escrow (payment held) | ዋስትና |
| payout | ክፍያ (to the instructor) |
| enrol | መመዝገብ |
| certificate | ሰርተፊኬት |
| wishlist | የምኞት ዝርዝር |
| review (rating) | ግምገማ |
| identity check (KYC) | የማንነት ማረጋገጫ |
| captions / transcript | የጽሑፍ ትርጉም / ግልባጭ |
| two-step verification | ባለ ሁለት ደረጃ ማረጋገጫ |
| recovery code | የመመለሻ ኮድ |
| birr (ETB) | ብር |
| Telebirr, CBE Birr, Chapa | ቴሌብር፣ ሲቢኢ ብር፣ ቻፓ |
