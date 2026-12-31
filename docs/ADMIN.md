# Admin console

The admin console at `/admin` (platform checklist part 9). Admins sign in with two-step
verification (`ADMIN_MFA_REQUIRED`, on by default).

## Pages

| Page | Area | What it does |
|---|---|---|
| `/admin` | everyone | totals; revenue for full and finance admins; background queues for full admins |
| `/admin/kyc` | Identity checks | instructor identity checks: open the full application (audited), approve, reject |
| `/admin/payouts` | Finance | payout requests: show the destination (audited), record each decision |
| `/admin/ledger` | Finance | every payment, searchable, paged, CSV export |
| `/admin/refunds` | Finance | refunds: retry failed ones, issue new ones |
| `/admin/users` | Support | accounts: search, suspend, reactivate, confirm an email address; full admins also change roles and admin areas, and export the newsletter list |
| `/admin/reports` | Support | reported reviews |
| `/admin/bookings` | Support | tutoring session outcomes (completed, no-show) |
| `/admin/disputes` | Support | help-session disputes |
| `/admin/sessions` | Support | sessions the meeting monitor flagged; clearing a flag lets the payout go ahead |
| `/admin/courses` | Content | every course: search, filter, publish, archive, delete |
| `/admin/categories` | Content | course categories |
| `/admin/audit` | full admins | the audit log, with filters |

## Admin areas

An admin can be limited to some areas: **Support**, **Identity checks**, **Finance** and
**Content**. An admin with no areas (the default, and every admin before part 9) can use
everything.

- A full admin sets another admin's areas on `/admin/users` (the Areas button), which calls
  `PATCH /api/admin/users/:id/admin-areas`. Nobody can change their own areas, so the last full
  admin can't lock everyone out. Each change is in the audit log as `admin.user.areas_changed`.
- The server enforces the areas in the global auth guard for every admin-only route
  (`backend/src/admin/admin-areas.ts`). A route that isn't listed there is for full admins
  only, so a new admin route is safe by default. `admin-areas.spec.ts` lists every admin-only
  route by area, so a new route shows up in review.
- Full admins only: role changes, admin areas, the audit log, queues, LTI and xAPI settings,
  and the newsletter export.
- The console hides pages an admin can't use, and `GET /api/admin/me` tells the console which
  areas they have.

## Lists

Users, courses, the ledger, flagged sessions and the audit log are paged (50 a page, at most
100 from the API) and searchable. The audit log pages by cursor and filters by action, target,
who did it and date.
