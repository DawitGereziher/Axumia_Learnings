import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Design system checks (checklist part 10, docs/DESIGN_SYSTEM.md).

const PAGES = ['/', '/instructors', '/login', '/register', '/forgot-password', '/privacy', '/am', '/am/login'];

test.describe('on a phone (360 px wide)', () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });

  for (const path of PAGES) {
    test(`${path} fits the screen with no sideways scrolling`, async ({ page }) => {
      await page.goto(path);
      await page.locator('main').first().waitFor();
      await page.waitForLoadState('networkidle');
      const overflow = await page.evaluate(() => {
        const width = document.documentElement.clientWidth;
        const wide = [...document.querySelectorAll<HTMLElement>('body *')]
          .filter((el) => {
            const r = el.getBoundingClientRect();
            const style = getComputedStyle(el);
            return r.width > 0 && r.right > width + 1 && style.position !== 'fixed' && !el.closest('[data-allow-overflow]');
          })
          .slice(0, 5)
          .map((el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}.${[...el.classList].join('.')} (${Math.round(el.getBoundingClientRect().right)}px)`);
        return { scroll: document.documentElement.scrollWidth, width, wide };
      });
      expect(overflow.scroll, `wider than the screen on ${path}: ${overflow.wide.join(', ')}`).toBeLessThanOrEqual(overflow.width + 1);
    });
  }
});

test.describe('in the light theme', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('theme', 'light'));
  });

  for (const path of ['/', '/login', '/register', '/instructors', '/privacy']) {
    test(`${path} has enough text contrast`, async ({ page }) => {
      await page.goto(path);
      await page.locator('main').first().waitFor();
      await page.waitForLoadState('networkidle');
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
      const results = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
      const found = results.violations.flatMap((v) =>
        v.nodes.slice(0, 8).map((n) => `${n.target.join(' ')}: ${n.failureSummary?.split('\n').slice(1, 2).join(' ').trim()}`),
      );
      expect(found, `low contrast in the light theme on ${path}`).toEqual([]);
    });
  }
});
