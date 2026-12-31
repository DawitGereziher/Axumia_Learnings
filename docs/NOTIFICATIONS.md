# Notifications

How Axumia tells learners and instructors that something happened (platform checklist part 8).

## Channels

| Channel | When | Can be turned off |
|---|---|---|
| Inbox (`/notifications`, the bell) | every notification | no: it is the record |
| Email | every notification, as it happens | per kind, in notification settings or with the link in the email |
| Push (phone, later browser) | every notification, once push is set up | per kind |
| Summary email | daily at 08:00 or Mondays at 08:00 Addis Ababa time, if chosen | off by default |
| SMS | session confirmations and reminders, payments, payouts, when `AFROMESSAGE_TOKEN` is set and a phone is on file | not yet |

Account messages (sign-in and deletion codes, password and payout account changes, the age check,
welcome) always go out and carry no unsubscribe link.

## Kinds

Every message lives in `backend/src/notifications/catalog`: one function per event, in English
(`en.ts`) and Amharic (`am.ts`), each filed under a kind people can turn off.

| Kind | Events |
|---|---|
| `bookings` | booking requested, confirmed, declined, cancelled (both sides), 24-hour and 1-hour reminders |
| `payments` | payment received, refund sent, refund started |
| `payouts` | payout sent, payout failed |
| `courses` | course published |
| `help` | help bid accepted |
| `account` | welcome, identity check received, approved, needs changes (always on) |

Adding a notification: add the event and its parameters to `catalog/types.ts`, its kind to
`EVENT_CATEGORY`, and its text to both `en.ts` and `am.ts` (the catalog test fails if one is
missing). Then call `inbox.notifyEvent(userId, event, params, link)` for the inbox and push, and
queue a job, or call `notifications.sendEvent(email, event, params)`, for the email.

Admin alerts can name a console area (`AdminAlert.area`); admins limited to other areas
don't get them. A new identity check alerts full admins and identity-check admins.

## Language and time

- The inbox stores English text plus the event's parameters, and shows each entry again in the
  reader's language when the inbox is read (the web sends the page language). Entries written
  before part 8 have no parameters and show as written.
- Emails and pushes use the account's language (`users.locale`); languages without a catalog
  get English.
- Session times are passed as ISO dates and shown in the reader's time zone (`users.time_zone`),
  East Africa Time when they have none.
- Meeting links are never put in emails or pushes: they stay on the bookings page, behind sign-in.

## Email

- One layout for every email: the brand header, the message, and a footer that says why the
  person got it, with links to notification settings and, for kinds that can be turned off, to
  stop that kind.
- Each email has a plain-text part, and `List-Unsubscribe` with `List-Unsubscribe-Post`
  (RFC 8058) so mail apps can show their own unsubscribe button. That button posts to
  `POST /api/notifications/unsubscribe?token=…` on `API_PUBLIC_URL`.
- The link in the footer opens `/notifications/unsubscribe`, which changes nothing until the
  person presses the button, so mail scanners that open links do not unsubscribe anyone.
- Tokens are an HMAC of the user and the kind (`NOTIFICATION_TOKEN_SECRET`, or `JWT_SECRET`).
  They don't expire, so old emails keep working, and they can only turn off email for that one
  kind. Changing the secret breaks old links.

## Push

Push goes through Firebase Cloud Messaging's HTTP v1 API, signed with a service account key; no
Firebase SDK is needed on the server.

1. Create a Firebase project and add the Android and iOS apps (`com.axumia.axumia_learning`).
2. In Project settings, Service accounts, generate a private key.
3. Put the JSON in the `FCM_SERVICE_ACCOUNT_JSON` secret (or mount it and set
   `FCM_SERVICE_ACCOUNT_FILE`). Until then `pushAvailable` is false, the settings page says push
   is not on yet, and nothing is sent.
4. The phone app registers its token with `POST /api/notifications/devices` after sign-in and
   removes it with `DELETE /api/notifications/devices` on sign-out. This needs the Firebase
   config files in the app (`google-services.json`, `GoogleService-Info.plist`) and the
   `firebase_messaging` package; that step is left for when the Firebase project exists.

Tokens that Firebase reports as gone are deleted. `push_notifications_total{outcome}` counts
sent, failed, unregistered and error.

## API

| Route | Who | What |
|---|---|---|
| `GET /api/notifications?page&locale` | signed in | inbox page |
| `GET /api/notifications/settings` | signed in | kinds turned off per channel, digest, whether push is on |
| `PUT /api/notifications/settings` | signed in | change any of those |
| `POST /api/notifications/devices` | signed in | register a push token |
| `DELETE /api/notifications/devices` | signed in | forget a push token |
| `POST /api/notifications/unsubscribe` | anyone with a token | stop one kind of email |

## Metrics

- `notification_emails_skipped_total{category}`: emails not sent because the person turned
  that kind off.
- `push_notifications_total{outcome}`.

## Not done yet

- Push registration in the phone app (needs the Firebase project, above).
- SMS preferences.
- Admin alerts, payout security emails and deletion emails are English only.
