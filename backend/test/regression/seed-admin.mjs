#!/usr/bin/env node
/**
 * Creates the gateway administrator in a throwaway test database, the way a real admin is
 * set up: sign-up through the API (real hashing and password policy), promotion to admin,
 * then two-step verification (TOTP) enrolled through the API. The TOTP secret is written to
 * a state file in the temp folder for the suites to sign in with.
 *
 *   DATABASE_URL=... INTERNAL_TEST_KEY=... node test/regression/seed-admin.mjs --url http://localhost:3000
 *
 * Refuses to run when NODE_ENV is production.
 */
import { writeFileSync } from 'fs';
import pg from 'pg';
import { ADMIN_EMAIL, ADMIN_PASSWORD } from './lib/admin.mjs';
import { STATE_FILE, closeHarness, totpNow } from './lib/harness.mjs';

if (process.env.NODE_ENV === 'production') {
  console.error('seed-admin refuses to run with NODE_ENV=production');
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is required');
  process.exit(1);
}
const urlArg = process.argv.indexOf('--url');
const baseUrl =
  (urlArg > -1 ? process.argv[urlArg + 1] : process.env.API_URL) ||
  'http://localhost:3000';
const headers = {
  'Content-Type': 'application/json',
  'x-internal-test-key': process.env.INTERNAL_TEST_KEY || '',
};

async function call(path, body, token) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: token ? { ...headers, Authorization: `Bearer ${token}` } : headers,
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

const signUp = await call('/auth/register', {
  email: ADMIN_EMAIL,
  password: ADMIN_PASSWORD,
  first_name: 'Release',
  last_name: 'Checker',
});
if (![200, 201, 409].includes(signUp.status)) {
  fail(`Sign-up failed: ${signUp.status} ${JSON.stringify(signUp.body)}`);
}

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const { rowCount } = await pool.query(
  `UPDATE users SET role = 'admin', is_email_verified = true WHERE lower(email) = lower($1)`,
  [ADMIN_EMAIL],
);
await pool.end();
if (rowCount !== 1) fail(`Expected one account for ${ADMIN_EMAIL}, found ${rowCount}`);

// Sign in with the password only (the harness passes logins straight through until a
// state file exists), then enrol TOTP.
const login = await call('/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
if (login.status !== 200 || !login.body?.accessToken) {
  fail(`Admin sign-in failed: ${login.status} ${JSON.stringify(login.body)}`);
}
const token = login.body.accessToken;
const setup = await call('/auth/mfa/totp/setup', {}, token);
if (setup.status !== 200 || !setup.body?.secret) {
  fail(`Two-step set-up failed: ${setup.status} ${JSON.stringify(setup.body)}`);
}
const confirm = await call('/auth/mfa/totp/confirm', { code: totpNow(setup.body.secret) }, token);
if (confirm.status !== 200) {
  fail(`Two-step confirm failed: ${confirm.status} ${JSON.stringify(confirm.body)}`);
}
writeFileSync(STATE_FILE, JSON.stringify({ email: ADMIN_EMAIL, secret: setup.body.secret }), {
  mode: 0o600,
});
await closeHarness();
console.log(`Gateway admin ready with two-step verification: ${ADMIN_EMAIL}`);
