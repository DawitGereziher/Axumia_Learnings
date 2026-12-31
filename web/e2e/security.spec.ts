import { test, expect } from '@playwright/test';

// Security headers on the pages people open (checklist part 32). A change that drops one of
// these fails here instead of in production.
for (const path of ['/', '/login', '/courses/amharic-for-beginners', '/am/messages']) {
  test(`${path} sends the security headers`, async ({ request }) => {
    const res = await request.get(path, { maxRedirects: 0 });
    const h = res.headers();
    const csp = h['content-security-policy'] ?? '';
    expect(csp, 'scripts run only with the nonce').toMatch(/script-src [^;]*'nonce-[A-Za-z0-9+/=_-]+'/);
    expect(csp).not.toMatch(/script-src [^;]*'unsafe-inline'/);
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(h['x-frame-options']).toBe('DENY');
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(h['permissions-policy']).toContain('camera=()');
    expect(h['strict-transport-security']).toMatch(/max-age=\d{8,}/);
  });
}

test('each page gets its own script nonce', async ({ request }) => {
  const nonce = async () =>
    /'nonce-([^']+)'/.exec((await request.get('/')).headers()['content-security-policy'] ?? '')?.[1];
  const [a, b] = [await nonce(), await nonce()];
  expect(a).toBeTruthy();
  expect(a).not.toBe(b);
});
