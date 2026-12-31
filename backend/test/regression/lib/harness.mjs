/**
 * Test-only glue that lets the gateway suites (written before phases 2 and 7) talk to the
 * API the way today's apps do, without any test switch in the server:
 *
 *  - sign-ups carry a birth date and accepted terms, as the web and mobile apps send;
 *  - the suites' old sample passwords ("Password123!") are found in public breach lists, which
 *    the API checks when it can reach them; every password of 8+ characters gets a fixed
 *    suffix on sign-up and sign-in alike, so the accounts are created and used as before;
 *  - a new account's email is marked confirmed in the throwaway database, standing in for
 *    the person typing the emailed code;
 *  - every new video lesson gets an English caption track, as instructors must add before
 *    publishing (phase 6); suites that test the captions rule itself use the API directly;
 *  - a new course gets a "Regression" category and a text lesson gets its text, which publishing
 *    needs since the course flow work;
 *  - the administrator signs in with two-step verification (TOTP), using the secret that
 *    seed-admin.mjs enrolled, and the session is reused for the run (a TOTP code works once).
 *
 * REGRESSION_DEBUG=1 prints the body of every 4xx/5xx answer to stderr.
 *
 * Active only when DATABASE_URL points at the test database; refuses NODE_ENV=production.
 */
import { createRequire } from 'module';
import { readFileSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { createHash } from 'crypto';
import pg from 'pg';

const require = createRequire(import.meta.url);
const { hotp, timeStep, base32Decode } = require('../../../../D-auth/utils/totp.js');

export const STATE_FILE =
  process.env.REGRESSION_STATE_FILE ||
  path.join(tmpdir(), 'axumia-regression-admin.json');

const ADMIN_EMAIL =
  process.env.REGRESSION_ADMIN_EMAIL || 'gateway-admin@regression.test';

let pool = null;
function db() {
  if (!pool) {
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
    pool.on('error', () => undefined);
  }
  return pool;
}

export function totpNow(secret, offsetSteps = 0) {
  return hotp(base32Decode(secret), timeStep(Date.now()) + offsetSteps);
}

const nativeFetch = globalThis.fetch;
let adminLogin = null; // { status, body, headers } of the verified admin sign-in

/** Same suffix for the same password, so sign-up and later sign-ins match. */
export function strengthen(password) {
  if (typeof password !== 'string' || password.length < 8) return password;
  if (password === ADMIN_PASSWORD_DEFAULT || password === process.env.REGRESSION_ADMIN_PASSWORD) {
    return password;
  }
  return `${password}~${createHash('sha256').update(password).digest('hex').slice(0, 10)}`;
}
const ADMIN_PASSWORD_DEFAULT = 'Blue-Kettle-Orbit-7319!';

function jsonBody(init) {
  try {
    return init?.body ? JSON.parse(init.body) : {};
  } catch {
    return null;
  }
}

function respond({ status, body, headers }) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...(headers || {}) },
  });
}

async function adminSignIn(url, init) {
  if (adminLogin) return respond(adminLogin);
  const first = await nativeFetch(url, init);
  const body = await first.clone().json().catch(() => null);
  if (!body?.mfaRequired) return first;
  if (!existsSync(STATE_FILE)) {
    throw new Error(`Run seed-admin.mjs first (no ${STATE_FILE})`);
  }
  const { secret } = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
  const verifyUrl = String(url).replace(/\/auth\/login.*$/, '/auth/mfa/verify');
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await nativeFetch(verifyUrl, {
      method: 'POST',
      headers: init.headers,
      body: JSON.stringify({ mfaToken: body.mfaToken, code: totpNow(secret) }),
    });
    const verified = await res.json().catch(() => null);
    if (res.ok) {
      adminLogin = { status: 200, body: verified };
      return respond(adminLogin);
    }
    // The code for this 30-second step was already used (seeding): wait for the next one.
    await new Promise((r) => setTimeout(r, 31_000 - (Date.now() % 30_000)));
  }
  throw new Error('Admin two-step sign-in failed');
}

const SAMPLE_VTT =
  'WEBVTT\n\n00:00:00.000 --> 00:00:04.000\nWelcome to this lesson.\n';

async function addCaptions(lessonUrl, headers, lessonId) {
  const origin = new URL(lessonUrl).origin;
  const form = new FormData();
  form.append('kind', 'captions');
  form.append('language', 'en');
  form.append('file', new Blob([SAMPLE_VTT], { type: 'text/vtt' }), 'captions.vtt');
  const sendHeaders = { ...(headers || {}) };
  delete sendHeaders['Content-Type'];
  const res = await nativeFetch(`${origin}/api/courses/lessons/${lessonId}/tracks`, {
    method: 'POST',
    headers: sendHeaders,
    body: form,
  });
  if (!res.ok) {
    throw new Error(`Adding captions failed: ${res.status} ${await res.text()}`);
  }
}

let categoryId = null;
/** The suites create courses as they were before categories became required to publish. */
async function regressionCategory() {
  if (categoryId) return categoryId;
  const { rows } = await db().query(
    `INSERT INTO categories (id, name, slug) VALUES (gen_random_uuid(), 'Regression', 'regression')
     ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
  );
  categoryId = rows[0].id;
  return categoryId;
}

export function installHarness() {
  if (!process.env.DATABASE_URL || globalThis.__axumiaHarness) return;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('The regression harness refuses to run with NODE_ENV=production');
  }
  globalThis.__axumiaHarness = true;
  globalThis.fetch = async (url, init = {}) => {
    const target = String(url);
    const method = (init.method || 'GET').toUpperCase();
    if (method === 'POST' && /\/auth\/register(\?|$)/.test(target)) {
      const body = jsonBody(init);
      if (body && typeof body === 'object') {
        body.password = strengthen(body.password);
        if (body.birth_date === undefined) body.birth_date = '1995-05-15';
        if (body.accept_terms === undefined) body.accept_terms = true;
        init = { ...init, body: JSON.stringify(body) };
      }
      const res = await nativeFetch(url, init);
      if (res.ok && body?.email) {
        await db().query(
          'UPDATE users SET is_email_verified = true WHERE lower(email) = lower($1)',
          [String(body.email)],
        );
      }
      return res;
    }
    if (method === 'POST' && /\/api\/courses(\?|$)/.test(target)) {
      const body = jsonBody(init);
      if (body && typeof body === 'object' && body.category_id === undefined) {
        body.category_id = await regressionCategory();
        init = { ...init, body: JSON.stringify(body) };
      }
    }
    if (method === 'POST' && /\/api\/courses\/[^/]+\/lessons(\?|$)/.test(target)) {
      let body = jsonBody(init);
      // A text lesson needs its text to be published (course flow); the old suites sent a link
      if (body?.content_type === 'text' && !body.description) {
        body = { ...body, description: 'Read this lesson before the quiz.' };
        init = { ...init, body: JSON.stringify(body) };
      }
      const res = await nativeFetch(url, init);
      if (res.ok && ['youtube', 'video'].includes(body?.content_type)) {
        const lesson = await res.clone().json().catch(() => null);
        if (lesson?.id) await addCaptions(target, init.headers, lesson.id);
      }
      return res;
    }
    if (method === 'POST' && /\/auth\/login(\?|$)/.test(target)) {
      const body = jsonBody(init);
      if (body?.email && String(body.email).toLowerCase() === ADMIN_EMAIL) {
        return adminSignIn(url, init);
      }
      if (body && typeof body.password === 'string') {
        init = { ...init, body: JSON.stringify({ ...body, password: strengthen(body.password) }) };
      }
    }
    const res = await nativeFetch(url, init);
    if (process.env.REGRESSION_DEBUG && res.status >= 400) {
      const text = await res.clone().text().catch(() => '');
      process.stderr.write(`    [${method} ${target.replace(/^https?:\/\/[^/]+/, '')} -> ${res.status}] ${text.slice(0, 300)}\n`);
    }
    return res;
  };
}

/**
 * Moves a learner's last watch heartbeat back in time, standing in for minutes of real
 * viewing (the server only counts watch time that elapsed time can explain, phase 4 L-07).
 */
export async function rewindWatchClock(purchaseId, lessonId, seconds) {
  const { rowCount } = await db().query(
    `UPDATE lesson_progress SET last_heartbeat_at = last_heartbeat_at - make_interval(secs => $3)
      WHERE purchase_id = $1 AND lesson_id = $2`,
    [purchaseId, lessonId, seconds],
  );
  if (rowCount !== 1) throw new Error('No progress row to rewind');
}

/**
 * Turns on two-step verification (TOTP) for a signed-in account, as an instructor must
 * before payouts (phase 2). Returns the new access token, which counts as verified.
 */
export async function enableTwoStep(baseUrl, accessToken) {
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${accessToken}`,
    'x-internal-test-key': process.env.INTERNAL_TEST_KEY || '',
  };
  const setup = await nativeFetch(`${baseUrl}/auth/mfa/totp/setup`, {
    method: 'POST',
    headers,
    body: '{}',
  }).then((r) => r.json());
  if (!setup?.secret) throw new Error(`Two-step set-up failed: ${JSON.stringify(setup)}`);
  const confirm = await nativeFetch(`${baseUrl}/auth/mfa/totp/confirm`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ code: totpNow(setup.secret) }),
  }).then((r) => r.json());
  if (!confirm?.accessToken) {
    throw new Error(`Two-step confirm failed: ${JSON.stringify(confirm)}`);
  }
  return { accessToken: confirm.accessToken, secret: setup.secret };
}

/**
 * Replaces the newest emailed code of a kind (payout destination, account deletion, ...) with
 * a known one, standing in for the person reading the email. Returns that code.
 */
export async function setEmailedCode(email, kind, code = '246810') {
  const { rows } = await db().query(
    `SELECT pr.id FROM privacy_requests pr JOIN users u ON u.id = pr.user_id
      WHERE lower(u.email) = lower($1) AND pr.kind = $2 AND pr.status = 'pending_code'
      ORDER BY pr.created_at DESC LIMIT 1`,
    [email, kind],
  );
  if (!rows[0]) throw new Error(`No pending ${kind} code for ${email}`);
  const hash = createHash('sha256').update(`${rows[0].id}:${code}`).digest('hex');
  await db().query('UPDATE privacy_requests SET code_hash = $2 WHERE id = $1', [rows[0].id, hash]);
  return code;
}

export async function closeHarness() {
  if (pool) await pool.end().catch(() => undefined);
  pool = null;
}

installHarness();
