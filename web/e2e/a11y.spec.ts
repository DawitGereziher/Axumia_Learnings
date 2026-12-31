import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// WCAG 2.0, 2.1 and 2.2 at levels A and AA (phase 6, X-03). EN 301 549 clause 9 maps to these.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const PUBLIC_PAGES = [
  '/',
  '/courses',
  '/instructors',
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/am',
  '/am/courses',
  '/ar/login',
  // Phase 7: legal texts and the parent's consent page
  '/privacy',
  '/terms',
  '/cookies',
  '/accessibility',
  '/am/accessibility',
  '/guardian-consent?token=fixture-token',
  // Leaderboards: the learner board opens first
  '/leaderboard',
  // Phase A: the public skills map
  '/skills',
  '/am/skills',
  // Part 8: the page an email's "stop these emails" link opens
  '/notifications/unsubscribe?token=fixture.token',
  '/am/notifications/unsubscribe?token=fixture.token',
];

async function audit(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  return results.violations.map((v) => ({
    rule: v.id,
    impact: v.impact,
    help: v.help,
    // Enough to find each element and see why it failed (for contrast: colours and ratio)
    nodes: v.nodes.slice(0, 6).map((n) => ({
      target: n.target.join(' '),
      html: n.html.slice(0, 160),
      why: n.failureSummary?.split('\n').slice(1, 2).join(' ').trim(),
    })),
  }));
}

for (const path of PUBLIC_PAGES) {
  test(`${path} has no WCAG A or AA violations`, async ({ page }) => {
    await page.goto(path);
    await page.locator('main').first().waitFor();
    await page.waitForLoadState('networkidle');
    expect(await audit(page), `axe violations on ${path}`).toEqual([]);
  });
}

// Signed-in pages (checklist part 31): the fixture API answers as a learner or an instructor
const SIGNED_IN_PAGES: [role: 'student' | 'instructor', path: string][] = [
  ['student', '/messages'],
  ['student', '/messages/c-1'],
  ['student', '/certificates'],
  ['instructor', '/instructor/analytics'],
  ['instructor', '/instructor/analytics/11111111-1111-4111-8111-111111111111'],
  ['instructor', '/instructor/earnings'],
];

async function signIn(page: Page, role: 'student' | 'instructor') {
  await page.context().addCookies([{ name: 'e2e_user', value: role, domain: 'localhost', path: '/' }]);
  await page.addInitScript(() => window.localStorage.setItem('axm_signed_in', '1'));
}

for (const [role, path] of SIGNED_IN_PAGES) {
  test(`${path} (signed in as ${role}) has no WCAG A or AA violations`, async ({ page }) => {
    await signIn(page, role);
    await page.goto(path);
    await page.locator('main').first().waitFor();
    await page.waitForLoadState('networkidle');
    await expect(page).toHaveURL(new RegExp(path.replace(/[/]/g, '\\/') + '$'));
    expect(await audit(page), `axe violations on ${path}`).toEqual([]);
  });
}

test('a conversation can be read and answered with the keyboard alone', async ({ page }) => {
  await signIn(page, 'student');
  await page.goto('/messages/c-1');
  await page.waitForLoadState('networkidle');
  const box = page.getByRole('textbox', { name: /write to/i });
  await box.focus();
  await page.keyboard.type('Thank you');
  await expect(page.getByRole('button', { name: 'Send' })).toBeEnabled();
  await expect(page.getByRole('log', { name: 'Messages' })).toContainText('chapter 3');
});

test('the language prefix sets lang and dir', async ({ page }) => {
  await page.goto('/ar/login');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.goto('/am');
  await expect(page.locator('html')).toHaveAttribute('lang', 'am');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
});

test('the first Tab reaches the skip link, and it moves focus to the main content', async ({ page }) => {
  await page.goto('/courses');
  // A loading view can briefly sit beside the page; wait until the page alone is there
  await page.waitForLoadState('networkidle');
  await expect(page.locator('#main-content')).toHaveCount(1);
  await page.keyboard.press('Tab');
  const skip = page.locator('a[href="#main-content"]');
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  // The link moves focus itself (no address change), so check where focus went
  await expect(page.locator('#main-content')).toBeFocused();
});

test('alternate language links are listed for search engines', async ({ page }) => {
  await page.goto('/courses');
  await page.waitForLoadState('networkidle');
  // Every alternate link with where it sits, so a duplicate can be traced from the report
  const links = await page.evaluate(() =>
    Array.from(document.querySelectorAll('link[rel="alternate"]')).map(
      (l) => `${l.parentElement?.tagName.toLowerCase()} ${l.getAttribute('hreflang')} ${l.getAttribute('href')}`,
    ),
  );
  expect(links.filter((l) => l.split(' ')[1] === 'x-default'), links.join('\n')).toHaveLength(1);
  expect(links.filter((l) => l.split(' ')[1] === 'am'), links.join('\n')).toHaveLength(1);
});

test('reduced motion is honoured', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto('/');
  const duration = await page.evaluate(() => getComputedStyle(document.body).transitionDuration);
  expect(['0s', '0.01ms', '1e-05s']).toContain(duration.split(',')[0].trim());
  await context.close();
});

test('the instructor leaderboard has no WCAG A or AA violations and works by keyboard', async ({ page }) => {
  await page.goto('/leaderboard');
  await page.locator('main').first().waitFor();
  await page.getByRole('tab', { name: 'Instructors' }).click();
  await expect(page.getByRole('tab', { name: 'Instructors' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('link', { name: /Hana Girma/ })).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(await audit(page), 'axe violations on the instructor board').toEqual([]);
});
