#!/usr/bin/env node
/**
 * 13-SECURITY-HEADERS-REGRESSION.MJS
 * Gateway Test Suite: the API's security headers, CORS for unknown origins, and error bodies
 * that don't leak internals (platform checklist part 32).
 *
 * Usage:
 *   node backend/test/regression/13-security-headers-regression.mjs [--url http://localhost:3000]
 */

import { fileURLToPath } from 'url';
import path from 'path';

const args = process.argv.slice(2);
const getArg = (flag, def) => {
  const i = args.indexOf(flag);
  return i !== -1 && args[i + 1] ? args[i + 1] : def;
};
const BASE_URL = getArg('--url', 'http://localhost:3000').replace(/\/$/, '');

const c = { reset: '\x1b[0m', green: '\x1b[32m', red: '\x1b[31m', grey: '\x1b[90m' };

export async function runSecurityHeadersRegression() {
  let passed = 0;
  let failed = 0;
  const check = (name, ok, detail = '') => {
    if (ok) {
      passed++;
      console.log(`  • ${name.padEnd(70)} ${c.green}✔ PASS${c.reset}`);
    } else {
      failed++;
      console.log(`  • ${name.padEnd(70)} ${c.red}✘ FAIL${c.reset} ${c.grey}${detail}${c.reset}`);
    }
  };

  const res = await fetch(`${BASE_URL}/api/courses`);
  const h = res.headers;
  check('API answers with nosniff', h.get('x-content-type-options') === 'nosniff', h.get('x-content-type-options') ?? 'missing');
  check('API refuses to be framed', /deny|sameorigin/i.test(h.get('x-frame-options') ?? ''), h.get('x-frame-options') ?? 'missing');
  check('API sends a referrer policy', !!h.get('referrer-policy'), 'missing');
  check('API sends HSTS', /max-age=\d+/.test(h.get('strict-transport-security') ?? ''), h.get('strict-transport-security') ?? 'missing');
  check('API does not name its framework', !h.get('x-powered-by'), h.get('x-powered-by') ?? '');

  const cors = await fetch(`${BASE_URL}/api/courses`, { headers: { Origin: 'https://evil.example' } });
  const allowed = cors.headers.get('access-control-allow-origin');
  check('CORS does not allow an unknown origin', allowed !== 'https://evil.example' && allowed !== '*', allowed ?? '');

  const missing = await fetch(`${BASE_URL}/api/this-route-does-not-exist`);
  const text = await missing.text();
  check('An unknown route is a 404', missing.status === 404, String(missing.status));
  check('Error bodies hold no stack trace', !/at \w+ \(|node_modules|\.ts:\d+/.test(text), text.slice(0, 120));

  const bad = await fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"email":',
  });
  const badText = await bad.text();
  check('Broken JSON is a 400 without internals', bad.status === 400 && !/SyntaxError at|node_modules/.test(badText), `${bad.status} ${badText.slice(0, 80)}`);

  console.log(`\n  ${passed} passed, ${failed} failed`);
  return failed === 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url) || process.argv[1] === path.resolve(fileURLToPath(import.meta.url))) {
  process.exit((await runSecurityHeadersRegression()) ? 0 : 1);
}
