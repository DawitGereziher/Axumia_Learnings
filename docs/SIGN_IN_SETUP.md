# Social sign-in setup (Google, Facebook, Microsoft, Apple)

The code for all four providers is in place. A provider switches itself on when its settings are
present in the API's environment, and the sign-in buttons (web sign-in and sign-up pages, mobile
sign-in screen) appear only for providers that are on. Nothing else needs to change.

Check what is on at any time: `GET <API>/auth/providers` answers e.g.
`{"google":true,"facebook":false,"microsoft":true,"apple":true}`.

## 1. The addresses you will be asked for

Every provider sends people back to the API at `/auth/<provider>/callback`. The API builds that
address from **`API_PUBLIC_URL`** (the public origin of the API, **without** `/api` and without a
trailing slash), unless `<PROVIDER>_CALLBACK_URL` is set, which then wins.

With `API_PUBLIC_URL=https://api.axumia.example` the addresses are:

| Provider  | Redirect / return URL to enter in the provider's console |
|-----------|-----------------------------------------------------------|
| Google    | `https://api.axumia.example/auth/google/callback`         |
| Facebook  | `https://api.axumia.example/auth/facebook/callback`       |
| Microsoft | `https://api.axumia.example/auth/microsoft/callback`      |
| Apple     | `https://api.axumia.example/auth/apple/callback`          |

If Nginx serves the web app and the API on one host (as in `nginx.conf`, which sends `/auth` to the
API), `API_PUBLIC_URL` is that host, e.g. `https://axumia.example`, and the addresses become
`https://axumia.example/auth/<provider>/callback`.

> `k8s/configmap-secrets.yaml` has `API_PUBLIC_URL: "https://ethiolearn.local/api"`. The code
> expects the origin only, so that value would produce `.../api/auth/...`. Drop the `/api` (or set
> the four `*_CALLBACK_URL` values explicitly).

The address must match **exactly** (scheme, host, path, no trailing slash) in the provider console.
After a successful sign-in people land on the web app's `/oauth-success` page, so `FRONTEND_URL`
must be the web app's public address too.

For local development the default is `http://localhost:3000/auth/<provider>/callback`. Google,
Facebook and Microsoft accept `http://localhost` addresses; **Apple does not** (https and a real
domain only), so test Apple through an https tunnel or on staging.

## 2. Microsoft (Azure portal)

1. Sign in at <https://portal.azure.com> with the account that should own the app, open
   **Microsoft Entra ID → App registrations → New registration**.
2. **Name:** `Axumia Learnings` (people see this on the consent screen).
3. **Supported account types:** choose
   *Accounts in any organizational directory (Any Microsoft Entra ID tenant – Multitenant) and
   personal Microsoft accounts (e.g. Skype, Xbox)*. This matches `MICROSOFT_TENANT_ID=common`.
   (Personal accounts only: `consumers`; work/school only: `organizations`; one organisation only:
   its Directory (tenant) ID.)
4. **Redirect URI:** platform **Web**, value `<API_PUBLIC_URL>/auth/microsoft/callback`
   (from the table above). Click **Register**.
5. On the app's **Overview** page copy **Application (client) ID** → `MICROSOFT_CLIENT_ID`.
6. For development, open **Authentication → Web → Add URI** and add
   `http://localhost:3000/auth/microsoft/callback`. Leave *Implicit grant* boxes unticked.
7. **Certificates & secrets → Client secrets → New client secret.** Pick an expiry (at most 24
   months; put a reminder in the calendar to renew it). Copy the **Value** column right away (it is
   shown once; the *Secret ID* is not the secret) → `MICROSOFT_CLIENT_SECRET`.
8. **Token configuration → Add optional claim → ID** and tick `email`, `given_name`,
   `family_name` and `xms_edov`. `xms_edov` tells us the organisation really owns the email domain.
   Without it, a work or school address counts as unverified: such a sign-in can create a new
   account (which then confirms the address by email code) but is never joined to an existing
   account with the same address. Personal Microsoft accounts are always treated as verified.
9. **API permissions:** the default *Microsoft Graph → User.Read* can stay; the app only needs
   `openid`, `profile` and `email`, which need no admin consent.
10. Optional but recommended for work accounts: **Branding & properties → Publisher verification**
    (needs a Microsoft Partner Network ID). Some organisations block sign-in to unverified
    multi-tenant apps.

Environment:

```env
MICROSOFT_CLIENT_ID=<Application (client) ID>
MICROSOFT_CLIENT_SECRET=<client secret Value>
MICROSOFT_TENANT_ID=common
```

## 3. Apple (Apple Developer portal)

Needs a paid Apple Developer Program membership. Everything is under
<https://developer.apple.com/account> → **Certificates, Identifiers & Profiles**.

1. **Team ID:** *Membership details* on the account page (10 characters) → `APPLE_TEAM_ID`.
2. **App ID** (skip if the iOS app already has one): **Identifiers → + → App IDs → App**.
   Description `Axumia Learnings`, Bundle ID *Explicit* = the iOS app's bundle ID. Under
   **Capabilities** tick **Sign in with Apple** (leave *Enable as a primary App ID*). Continue →
   Register.
3. **Services ID** (this is what the web flow uses): **Identifiers → + → Services IDs**.
   Description `Axumia web sign-in`, Identifier e.g. `com.axumia.signin` → Continue → Register.
   Open it again, tick **Sign in with Apple → Configure**:
   - **Primary App ID:** the App ID from step 2.
   - **Domains and Subdomains:** the API's host name only, e.g. `api.axumia.example`
     (no `https://`, no path).
   - **Return URLs:** `<API_PUBLIC_URL>/auth/apple/callback`, e.g.
     `https://api.axumia.example/auth/apple/callback`.
   - Next → Done → Continue → **Save**.
   The Services ID identifier → `APPLE_CLIENT_ID` (not the bundle ID).
4. **Private key:** **Keys → +**. Name `Axumia Sign in with Apple`, tick **Sign in with Apple →
   Configure**, choose the App ID from step 2 → Save → Continue → Register. **Download** the
   `AuthKey_<KEYID>.p8` file (Apple lets you download it only once; keep it in the password
   manager). The **Key ID** shown on that page → `APPLE_KEY_ID`; the file's contents →
   `APPLE_PRIVATE_KEY`.
5. **Email relay:** people may choose *Hide My Email*; their address then looks like
   `xyz@privaterelay.appleid.com`. Mail from us reaches them only if our sending domain is
   registered: **Services → Sign in with Apple for Email Communication → Configure**, add the domain
   of `SMTP_FROM` (or the exact address) and make sure the domain has SPF set up. Otherwise welcome,
   verification and reset emails to those users bounce.

Environment (the key may be pasted as it is inside double quotes, or on one line with `\n` where
the line breaks were):

```env
APPLE_CLIENT_ID=com.axumia.signin
APPLE_TEAM_ID=ABCDE12345
APPLE_KEY_ID=XYZ987WVU6
APPLE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nMIGTAgEAMBMGByqGSM49...\n-----END PRIVATE KEY-----"
```

All four must be set; if only some are, the API logs a warning and leaves Apple off. The API makes
a fresh short-lived client secret (an ES256 JWT signed with this key) for every sign-in, so there is
no 6-month secret to renew. The key itself does not expire; if it is ever revoked, make a new one
and replace `APPLE_KEY_ID` and `APPLE_PRIVATE_KEY`.

Apple sends a person's name only on their very first sign-in; the API saves it then.

## 4. Google (short)

1. <https://console.cloud.google.com> → **APIs & Services → OAuth consent screen**: External, app
   name, support email, your domain under *Authorized domains*, scopes `openid`, `email`,
   `profile`; publish the app when ready.
2. **Credentials → Create credentials → OAuth client ID → Web application.** Under **Authorized
   redirect URIs** add `<API_PUBLIC_URL>/auth/google/callback` (and
   `http://localhost:3000/auth/google/callback` for development).
3. Client ID → `GOOGLE_CLIENT_ID`, client secret → `GOOGLE_CLIENT_SECRET`. The same client is used
   for linking Google Meet (session monitoring), so its `GOOGLE_MEET_REDIRECT_URI` must be in the
   same list.

## 5. Facebook (short)

1. <https://developers.facebook.com> → **My Apps → Create app**, use case *Authenticate and request
   data from users with Facebook Login*.
2. **Facebook Login → Settings → Valid OAuth Redirect URIs:** `<API_PUBLIC_URL>/auth/facebook/callback`.
3. **App settings → Basic:** App ID → `FACEBOOK_CLIENT_ID`, App secret → `FACEBOOK_CLIENT_SECRET`;
   fill in the privacy policy URL, then switch the app to **Live**.

## 6. After setting the values

1. Restart the API.
2. `GET <API>/auth/providers` shows `true` for each provider you configured.
3. Sign in once on the website with each provider. On the phone app, Microsoft and Apple appear on
   the sign-in screen; they open in an in-app browser and finish in the app.

Notes:

- The phone app offers only Microsoft and Apple: Google and Facebook refuse sign-in inside in-app
  browsers, so they would need a system-browser flow with an app link (not built).
- On iOS, App Review requires Sign in with Apple whenever another provider (here Microsoft) is
  offered, so turn on Apple whenever Microsoft is on. App Review may also ask for the native Apple
  sign-in sheet instead of the web page; that needs the iOS app's own work (not built).
- `/auth` endpoints share a limit of 20 requests per minute per IP address.
