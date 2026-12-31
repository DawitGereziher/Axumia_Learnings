import { test, expect, type APIRequestContext } from '@playwright/test';

// What search engines and link previews read (platform checklist part 5). These checks fetch the
// HTML without running scripts, as link-preview crawlers do. Next.js streams page metadata after
// the first bytes for browsers but puts it in <head> for crawlers it knows; Telegram's preview
// bot, the one most links in Ethiopia are shared through, is one of them. The fixture API
// (e2e/fixture-api.mjs) serves one course and one instructor; SITE_URL is the web server's address.
const SITE = 'http://localhost:3100';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- free-form schema.org objects
type JsonLdNode = Record<string, any>;

interface Html { title: string; meta(attr: string, value: string): string | undefined; link(rel: string, hreflang?: string): string | undefined; jsonLd: JsonLdNode[] }

const decode = (s: string) =>
  s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'");

async function load(request: APIRequestContext, path: string): Promise<Html> {
  const res = await request.get(path, { headers: { 'User-Agent': 'TelegramBot (like TwitterBot)' } });
  expect(res.status(), path).toBe(200);
  const html = await res.text();
  const head = html.slice(0, html.indexOf('</head>') + 1 || undefined);
  const tags = (name: string) => [...head.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'g'))].map((m) => m[0]);
  const attr = (tag: string, a: string) => {
    const m = new RegExp(`\\s${a}="([^"]*)"`).exec(tag);
    return m ? decode(m[1]) : undefined;
  };
  return {
    title: decode(/<title>([^<]*)<\/title>/.exec(head)?.[1] ?? ''),
    meta: (a, v) => {
      const tag = tags('meta').find((t) => attr(t, a) === v);
      return tag ? attr(tag, 'content') : undefined;
    },
    link: (rel, hreflang) => {
      const tag = tags('link').find((t) => attr(t, 'rel') === rel && (hreflang ? attr(t, 'hrefLang') === hreflang || attr(t, 'hreflang') === hreflang : true));
      return tag ? attr(tag, 'href') : undefined;
    },
    jsonLd: [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].flatMap((m) => {
      const data = JSON.parse(m[1]);
      return Array.isArray(data) ? data : [data];
    }),
  };
}

test('the home page names the site and its search', async ({ request }) => {
  const page = await load(request, '/');
  const graph: JsonLdNode[] = page.jsonLd.flatMap((d) => d['@graph'] ?? [d]);
  const website = graph.find((d) => d['@type'] === 'WebSite');
  expect(website?.potentialAction?.target?.urlTemplate).toBe(`${SITE}/courses?search={search_term_string}`);
  expect(page.link('canonical')).toBe(SITE);
  expect(page.meta('property', 'og:image')).toBe(`${SITE}/logo.png`);
});

test('a course page has its own title, description, preview and Course data', async ({ request }) => {
  const page = await load(request, '/courses/amharic-for-beginners');
  expect(page.title).toMatch(/^Amharic for Beginners \| /);
  expect(page.meta('name', 'description')).toMatch(/^Learn to read and write Fidel/);
  expect(page.meta('property', 'og:title')).toBe('Amharic for Beginners');
  expect(page.meta('property', 'og:url')).toBe(`${SITE}/courses/amharic-for-beginners`);
  expect(page.link('canonical')).toBe(`${SITE}/courses/amharic-for-beginners`);
  expect(page.link('alternate', 'am')).toBe(`${SITE}/am/courses/amharic-for-beginners`);
  // Partly translated languages get no alternate: their pages are mostly English
  expect(page.link('alternate', 'om')).toBeUndefined();

  const course = page.jsonLd.find((d) => d['@type'] === 'Course');
  expect(course).toMatchObject({
    name: 'Amharic for Beginners',
    offers: { price: '450.00', priceCurrency: 'ETB', category: 'Paid' },
    aggregateRating: { ratingValue: 4.6, reviewCount: 12 },
    creator: { name: 'Hanna Tesfaye' },
  });
  expect(course?.description).not.toContain('<p>');
  expect(page.jsonLd.find((d) => d['@type'] === 'BreadcrumbList')?.itemListElement).toHaveLength(3);
});

test('a language version of a course page is its own canonical', async ({ request }) => {
  const page = await load(request, '/am/courses/amharic-for-beginners');
  expect(page.link('canonical')).toBe(`${SITE}/am/courses/amharic-for-beginners`);
});

test('an instructor page has a ProfilePage', async ({ request }) => {
  const page = await load(request, '/instructors/p-1');
  expect(page.title).toMatch(/^Hanna Tesfaye: Amharic teacher \| /);
  const profile = page.jsonLd.find((d) => d['@type'] === 'ProfilePage');
  expect(profile?.mainEntity).toMatchObject({ '@type': 'Person', name: 'Hanna Tesfaye', jobTitle: 'Amharic teacher' });
});

test('the catalogue has its own title', async ({ request }) => {
  const page = await load(request, '/courses');
  expect(page.title).toMatch(/^Browse courses \| /);
});

test('private pages are kept out of search results', async ({ request }) => {
  for (const path of ['/verify/certificate/AX-2026-0001', '/courses/amharic-for-beginners/learn', '/dashboard']) {
    const page = await load(request, path);
    expect(page.meta('name', 'robots'), path).toMatch(/noindex/);
    expect(page.link('canonical'), path).toBeUndefined();
  }
});

test('robots.txt and the sitemap', async ({ request }) => {
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toContain(`Sitemap: ${SITE}/sitemap.xml`);
  expect(robots).toContain('Disallow: /dashboard');
  expect(robots).toContain('Disallow: /am/dashboard');
  expect(robots).not.toMatch(/Disallow: \/verify$/m);

  const sitemap = await (await request.get('/sitemap.xml')).text();
  expect(sitemap).toContain(`<loc>${SITE}/courses/amharic-for-beginners</loc>`);
  expect(sitemap).toContain(`<loc>${SITE}/instructors/p-1</loc>`);
  expect(sitemap).toContain(`hreflang="am" href="${SITE}/am/courses/amharic-for-beginners"`);
  expect(sitemap).not.toContain('hreflang="om"');
});
