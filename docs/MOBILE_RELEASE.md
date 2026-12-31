# Releasing the phone app

Platform checklist part 7. How to build the Android and iOS app for testers and the stores,
what each build talks to, and what to answer in the stores' privacy forms.

## Builds per environment

Each environment is one file in `mobile/config/`, passed at build time:

| File | For | API |
|---|---|---|
| `config/dev.json` | Your own machine (emulator: `10.0.2.2`) | The local API, plain http allowed |
| `config/staging.json` | Testers (Play internal testing, TestFlight) | Fill in `API_BASE_URL` and `WEB_BASE_URL` |
| `config/production.json` | The stores | Fill in `API_BASE_URL` and `WEB_BASE_URL` |

```bash
cd mobile
flutter run --dart-define-from-file=config/dev.json
flutter build appbundle --release --dart-define-from-file=config/production.json \
  --build-name=1.0.0 --build-number=12 --dart-define=APP_VERSION=1.0.0+12
flutter build ipa --release --dart-define-from-file=config/production.json \
  --build-name=1.0.0 --build-number=12 --dart-define=APP_VERSION=1.0.0+12
```

`MEDIA_BASE_URL` (public course pictures) is optional and defaults to the current storage bucket.

**A release build checks its own settings when it starts.** If `APP_ENV` isn't `staging` or
`production`, or an address is missing, uses plain http, or points at `localhost`, `10.0.2.2`, a
home network or `example.com`, the app shows "This build is not set up" with the reasons instead
of the sign-in screen. A wrong build is caught on the first test install and never reaches a
learner. Release builds also refuse plain http at the system level (`usesCleartextTraffic`);
debug and profile builds allow it for the local API.

`--build-number` must go up with every upload; use the CI run number.

All three environments install as the same app (`com.axumia.axumia_learning`), so one phone
holds one of them at a time. Separate installable flavours need Android product flavours and
iOS schemes, which can be added when testers need staging and production side by side.

## Android signing

Google Play needs every build signed with your **upload key**. Create it once and keep it, with
its passwords, in your password manager and a second safe place; it is not in git.

```bash
keytool -genkey -v -keystore ~/axumia-upload.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
```

Then create `mobile/android/key.properties` (ignored by git):

```properties
storeFile=/home/you/axumia-upload.jks
storePassword=…
keyAlias=upload
keyPassword=…
```

Without `key.properties`, `flutter build apk --release` and `appbundle --release` stop with a
message, so a store build can't be signed with the shared debug key by mistake. For a local test
build only, set `ORG_GRADLE_PROJECT_allowDebugSigning=true` (CI does this to check that the
release build compiles). Turn on **Play App Signing** when you create the app in the Play
Console; Google then holds the real signing key and the upload key can be replaced if lost.

The application ID `com.axumia.axumia_learning` is permanent once published. Change it before the
first upload if you want another one (for example `com.axumia.learn`), in
`android/app/build.gradle.kts` and the iOS bundle identifier in Xcode.

## iOS

Signing is done in Xcode (Runner target, Signing & Capabilities) with your Apple Developer team.
Before the first App Store upload:

* Add a privacy manifest (`PrivacyInfo.xcprivacy`) in Xcode, File, New, File, App Privacy. The
  app itself uses `UserDefaults` (through `shared_preferences`; reason `CA92.1`); the plugins
  ship their own manifests.
* An iOS app that offers Google or Facebook sign-in must also offer a privacy-focused option such
  as Sign in with Apple (App Review guideline 4.8). The API supports it (`docs/SIGN_IN_SETUP.md`),
  and the app shows it when the server has it switched on.

## Icons and launch screen

The app icon is the Axum stele from the brand logo on gold (`web/public/axumia_logo_concept_v4.png`),
in every size Android and iOS need, with an Android 8+ adaptive icon. The launch screen is the
app's dark background with the stele. To change them, replace the files in
`android/app/src/main/res/mipmap-*` and `ios/Runner/Assets.xcassets/AppIcon.appiconset`, keeping
the names and sizes.

## Crash reports

Errors the app can't recover from are sent to the API (`POST /api/telemetry/client-errors`), which
logs them, counts them (`client_errors_total{platform}`) and passes them to the same error
tracking as the server's errors when `SENTRY_DSN` is set (`docs/operations/OBSERVABILITY.md`).
Reports carry the error type, message, stack, app version and environment, and nothing that
identifies the person; the API removes emails, tokens and query strings again. Debug builds
print errors to the console instead. Crashes in native code (rare in a Flutter app) are not
caught; add a native crash reporter if the store consoles show them.

## Store privacy forms

What to answer, as the app works today. Check again when features change.

**Collected and linked to the account:** name, email address, date of birth (age check),
phone number if the person adds it, profile photo if added, purchases and their amounts,
learning progress, quiz answers, reviews, questions and help requests they post.

**Not collected:** location, contacts, photos library (only a photo the person picks to
upload), card or bank numbers (payment happens on Chapa's own page), advertising ID, browsing
outside the app.

**Crash reports:** collected, not linked to the person, used for app functionality only.

**Shared with:** Chapa (to take a payment), Google, Facebook, Microsoft or Apple (only when the
person chooses that sign-in), YouTube (videos that instructors host there).

**Security:** all traffic is encrypted (https only in release builds). People can delete their
account in the app (Profile, Privacy and your data) and on the web (Settings, Privacy); give
the web address `https://<your site>/settings` in Play's data deletion field.

**Permissions:** the Android app asks for internet access only.

## Not in this part

Offline lesson downloads and the instructor's bookings and course status screens are features,
not release work; they are tracked with the learning player (part 18) and tutoring bookings
(part 24).
