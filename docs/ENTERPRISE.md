# Schools and companies: sign-in, directory sync, invoices and dashboards (phase G)

## Single sign-on (OpenID Connect)

An organisation can let its people sign in with their work or school account (Microsoft Entra ID, Google Workspace, Okta or any OpenID Connect provider).

1. The organisation registers Axumia as a web app with its provider, with the redirect address `https://<api>/api/sso/callback`, and sends Axumia support the issuer address, client ID and client secret.
2. Axumia staff check that the organisation owns each email domain (a DNS record or a signed letter), then enter the details at **Admin → Organisations → Sign-in and billing** and turn sign-in on. Shared domains such as gmail.com are refused, and one domain belongs to one organisation.
3. People go to **Sign in with your school or company** on the sign-in page and type their address.

How accounts are matched:

- A person who signed in this way before is recognised by the provider's subject id, even if their address changed.
- Otherwise the provider must confirm (`email_verified`) an address on one of the organisation's domains. An Axumia account with that address is linked; Axumia staff accounts are never linked this way. If there is no account, one is made with the confirmed address.
- With "add people when they first sign in" on, they join the organisation if a seat is free. The sign-in page tells them first what the organisation will see (the same as an invite says). Someone the directory switched off does not rejoin by signing in.

Technical notes: authorization code flow with PKCE (S256), `state` and `nonce` kept server-side for 10 minutes and used once, ID token checked for RS256 signature (provider JWKS, cached 10 minutes), issuer, audience, expiry and nonce. The client secret is stored encrypted with `ENCRYPTION_KEY`. The session is handed to the web app with a one-time code in the URL fragment (2 minutes). Accounts with two-step verification still get the second step.

**SAML is not built.** It needs an XML signature library added to the backend; that choice is left to the owner. Most providers that offer SAML also offer OpenID Connect.

## Directory sync (SCIM 2.0)

Owners make a token at **Organisation → Single sign-on** and give their directory the address `https://<api>/api/scim/v2` and the token. Supported: `Users` list (filters `userName eq` and `externalId eq`), get, create, replace, patch (`active`, names, `externalId`), delete, and `ServiceProviderConfig`. Groups are not supported.

- A new address gets an account and joins (if a seat is free).
- An address that already has its own Axumia account gets an **invite** and shows as inactive until the person accepts, because joining lets the organisation see their progress. Its name is not changed by the directory.
- Switching someone off or deleting them removes them from the organisation and its courses, never their account. Owners are managed in Axumia only.

Tokens are stored hashed, shown once, at most five active per organisation, and can be revoked.

## Seat invoices

Staff make a draft for a period at the organisation's seat count; owners and admins see issued invoices at **Organisation → Billing** and keep the billing details (registered name, TIN, VAT registration, address) up to date. An invoice is: seats × monthly seat price × months, plus VAT (15% by default). Issuing gives it a number `AXM-YYYY-NNNNNN` and freezes the seller's and buyer's details. Staff record payment (for example a bank transfer reference). Drafts can be deleted; issued invoices are cancelled and kept; paid ones need a credit note (not built).

Configuration (all needed from the owner before invoices can be issued):

| Variable | Meaning |
|---|---|
| `ORG_SEAT_MONTHLY_PRICE_ETB` | Price per seat per month in birr |
| `BILLING_VAT_BP` | VAT in basis points, default 1500 (15%) |
| `BILLING_SELLER_NAME`, `BILLING_SELLER_TIN`, `BILLING_SELLER_VAT_NUMBER`, `BILLING_SELLER_ADDRESS` | Axumia's own details printed on invoices |

An accountant should check the invoice layout against the Ministry of Revenue's rules before real use, including whether Axumia must use a registered sales register or e-invoicing system. Online card or Chapa payment of invoices is not built; the invoice is paid by transfer and marked paid.

## Dashboards and the school edition

Managers see **Organisation → Dashboard**: seats used, members active in the last 7 days, average progress, finished courses, progress per course and members who have stalled (given a course over two weeks ago, not finished, nothing done for two weeks). It uses only what the members report already shows.

Staff can mark an organisation as a **school**. A school's dashboard also shows how many skills members have mastered and links to mock exam results and predicted Grade 12 scores (phase C), and schools can run supervised mock exams (phase F) and cohorts with live classes (phase E).

LTI 1.3 for schools that use Moodle, Canvas or another learning platform was already built (see the `lti` module in docs/ARCHITECTURE.md).
