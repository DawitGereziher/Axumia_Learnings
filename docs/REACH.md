# Reach: data saver, offline practice, Telegram and SMS (phase D)

Phase D makes Axumia usable on cheap phones, small data bundles and weak connections.

## Data saver

- Each learner can turn on **data saver** in Settings → Data and reminders (`/settings/data-and-reminders`).
- Two modes: **small video** (the lowest rung of the HLS ladder only) and **sound only** (a 48 kbps AAC rendition the transcoder now adds to every video).
- The lesson API returns `data_saver` (current mode and the three playlist addresses) and `data_mb`, an estimate of what the lesson costs in data at the chosen quality. The learn page shows it next to the player.
- Saver playlists are served at `GET /content/hls/:lessonId/:token/saver-low.m3u8` and `saver-audio.m3u8`. They are filtered copies of the master playlist, signed the same way.
- Videos transcoded before phase D have no sound-only rendition. Uploading the video again adds it; until then sound-only falls back to the small video.

## Offline practice

- Review, adaptive and placement practice (phase A) download their questions with answers when a session starts, so learners can keep answering offline. Answers are kept in the browser (`axumia.practice.v1`) and sync when the connection returns. Sync is idempotent by client id.
- The web app is installable (`/manifest.webmanifest`) and `public/sw.js` keeps the practice and skills pages and the app's own scripts on the device. The worker never stores API responses, so no learner data lives in it.
- Not yet built: downloading paid lesson videos to the phone. That needs a decision on DRM and on how long a download may stay on a device.

## Telegram

Set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` and `TELEGRAM_WEBHOOK_SECRET`. With no token, Telegram is switched off and the settings page says so.

1. Create the bot with @BotFather and set its menu button to `<FRONTEND_URL>/tg`.
2. As an administrator, call `POST /reach/admin/telegram/webhook` once. It registers `<API_PUBLIC_URL>/telegram/webhook` with the secret.
3. Learners link their account from Settings → Data and reminders. They get a one-time code in a `t.me/<bot>?start=<code>` link; the bot matches it to their account.

What the bot does: `/review` sends a due question with answer buttons, `/today` shows what is due, `/stop` turns reminders off, `/help` lists commands. Daily reminders go out at the hour each learner picks (Ethiopian time).

**Mini app.** `/tg` is the entry page Telegram opens. It sends Telegram's signed launch data to `POST /telegram/webapp/session`; the API checks the signature with the bot token, finds the linked account and starts a normal session. Staff and administrator accounts can't sign in this way. `/tg` may be framed by Telegram Web only.

## SMS

Set `SMS_REMINDERS_ENABLED=true` and the AfroMessage settings. `SMS_DAILY_LIMIT` caps texts per day across all learners (default 500), because every text costs money.

- Learners add and confirm an Ethiopian mobile number with a six-digit code.
- A reminder text carries one question with lettered options. Replies: the letter answers, `GO` sends another question, `STOP` ends reminders.
- Replies need an inbound SMS route from the provider to `POST /reach/sms/inbound` with the header `x-axumia-sms-secret: <SMS_INBOUND_SECRET>` and a JSON body `{ "from": "+2519…", "text": "B" }`. Without it, texts are one-way reminders.

## Low-end phone budget

CI fails when:

- a key web page's JavaScript (gzipped, framework included) goes over its budget in `web/scripts/check-budget.mjs` (`npm run budget:check` after a build), or
- the Android release APK goes over 70 MB.

Raise a budget only on purpose, in the same pull request that needs it.

## Privacy

Reach settings, the phone number (with masked display), the Telegram chat link and the questions sent over Telegram or SMS are part of the learner's data export and are deleted with the account. See `docs/privacy/DATA_MAP.md`.
