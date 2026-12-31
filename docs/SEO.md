# Search engines, link previews and page speed

Platform checklist part 5. What the public pages tell search engines and the apps people share
links in (Telegram, WhatsApp, Facebook), and what keeps the first screen fast on slow phones.

## Set the site's address

The web app needs its public address to write canonical links, language alternates, the sitemap
and link previews. Set `SITE_URL` (for example `https://learn.axumia.com`) in the web pod's
environment; `k8s/configmap-secrets.yaml` has it next to `FRONTEND_URL`. It is read when the
server runs, so one image serves staging and production. `NEXT_PUBLIC_SITE_URL`, the older name,
still works but is fixed when the image is built. With neither set, pages carry no canonical,
alternates or structured data, and the sitemap is empty.

The web pod reads public data from `API_INTERNAL_URL` (the in-cluster API address), with
`NEXT_PUBLIC_API_URL` as the fallback. Answers are cached for 5 minutes (pages) and an hour
(sitemap), and a failed read never breaks a page: it only leaves out that page's details.

## What each public page carries

| Page | Title and description | Link preview | Structured data (schema.org) |
|---|---|---|---|
| Home | Site title and description | Site logo | Organization, WebSite with a search box (SearchAction) |
| Catalogue `/courses` | "Browse courses" | Yes | none |
| Course `/courses/{slug}` | Course title, start of its description | Course thumbnail | Course (provider, instructor, price, rating), BreadcrumbList |
| Instructors `/instructors` | "Find an instructor" | Yes | none |
| Instructor `/instructors/{id}` | Name and headline, start of the bio | Profile photo | ProfilePage with a Person, BreadcrumbList |

Every public page has a canonical address and an `hreflang` alternate per language plus
`x-default`. A course opened by its id points to its slug as the canonical address.

Only published courses get any of this: the API answers 404 to a reader with no session for
drafts and archived courses, so their pages fall back to the site-wide title. A paused
instructor's profile keeps working by its link but is marked `noindex`.

Next.js puts this metadata in `<head>` for crawlers it recognises (Googlebot, Bingbot, Facebook,
WhatsApp, Twitter, Telegram's bot, which presents itself "like TwitterBot", and others) and
streams it just after the first bytes for browsers.

## Kept out of search results

`src/lib/seo/metadata.ts` lists the private prefixes (dashboard, settings, admin, instructor
tools, receipts, the learning player, payment pages, account pages and others). Those pages get
`noindex` and no language alternates, and `robots.txt` disallows them in every language.

The certificate check `/verify/certificate/{number}` shows a learner's name, so it is `noindex`
too, but stays crawlable so search engines can read that and drop it.

## Sitemap and robots

* `/sitemap.xml`: the public static pages, every published course and every approved, active
  instructor, each with its language alternates. Built when asked for, from API answers cached
  for an hour, so a new course appears without a new build. It pages through the API (100 at a
  time, 10,000 of each at most), well under the 50,000-address limit of one sitemap.
* `/robots.txt`: allows everything else and points to the sitemap. Submit the sitemap address in
  Google Search Console and Bing Webmaster Tools once the site is live.

## Page speed

* The home page's large picture (the hero) is loaded first and sent resized as AVIF or WebP:
  the 442 KB PNG becomes about 18 KB at the size phones show it.
* `next.config.ts` turns on AVIF and WebP for every `next/image` and keeps optimised images for a
  day. Replace an asset under a new file name to change it sooner.
* The image optimiser (sharp) ships in the standalone image; nothing extra to install.

## Checks

`web/e2e/seo.spec.ts` runs with the accessibility checks in CI (`npm run test:a11y`, the fixture
API in `web/e2e/fixture-api.mjs`). It fetches pages without running scripts, as link-preview
bots do, and checks titles, descriptions, canonical and language links, Open Graph tags, the
Course and ProfilePage data, `noindex` on private pages, `robots.txt` and the sitemap.

To check a live page by hand: Google's Rich Results Test (search.google.com/test/rich-results)
for the structured data, and sending the link to yourself on Telegram for the preview.

## Not done here

The catalogue, course and instructor pages still draw their main content in the browser, so a
crawler that runs no scripts sees the metadata and structured data but not the full page text.
Google and Bing run scripts and index it. Rendering those pages on the server means rewriting
`courses/[slug]/page.tsx`, which pull request 11 is redesigning, so it waits until that merges.
