const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');

const { AuthManager } = require('../core/AuthManager');
const MemoryAdapter = require('./support/MemoryAdapter');
const { hotp, base32Decode, timeStep } = require('../utils/totp');

const ORIGIN = 'https://app.example.com';
const ENV = {
    NODE_ENV: 'test',
    JWT_SECRET: 's'.repeat(48),
    ENCRYPTION_KEY: 'cd'.repeat(32),
    FRONTEND_URL: ORIGIN,
    PASSWORD_BREACH_CHECK: 'false',
};
const PASSWORD = 'correct horse battery';

function setup(overrides = {}) {
    const adapter = new MemoryAdapter();
    const sent = [];
    const manager = new AuthManager({
        adapter,
        env: { ...ENV, ...(overrides.env || {}) },
        appName: 'Axumia',
        cors: { origin: [ORIGIN], credentials: true },
        session: overrides.session,
        emailService: {
            sendVerificationEmail: async (to, data) => sent.push({ to, ...data }),
            sendPasswordResetEmail: async (to, data) => sent.push({ to, ...data }),
        },
        plugins: overrides.plugins,
        onRegistered: overrides.onRegistered,
    });
    const app = express();
    app.set('trust proxy', 1);
    app.use('/auth', manager.router);
    return { app, adapter, manager, sent };
}

async function register(app, email = 'abebe@example.com', extra = {}) {
    const res = await request(app).post('/auth/register')
        .send({ email, password: PASSWORD, first_name: 'Abebe', last_name: 'Kebede', ...extra });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body;
}

function totpNow(secret, offsetSteps = 0) {
    return hotp(base32Decode(secret), timeStep() + offsetSteps);
}

function cookieJar(res) {
    return (res.headers['set-cookie'] || []).map((c) => c.split(';')[0]).filter((c) => !c.endsWith('='));
}

test('register returns tokens, hashes secrets and sends a verification code', async () => {
    const { app, adapter, sent } = setup();
    const body = await register(app);
    assert.ok(body.accessToken && body.refreshToken);
    assert.equal(body.user.email, 'abebe@example.com');
    assert.equal(sent.length, 1);
    const stored = adapter.refresh[0];
    assert.notEqual(stored.tokenHash, body.refreshToken, 'refresh token is stored hashed');
    assert.equal(adapter.audit.at(-1).action, 'auth.registered');
});

test('register rejects weak passwords and duplicate emails', async () => {
    const { app } = setup();
    const weak = await request(app).post('/auth/register').send({ email: 'x@example.com', password: 'password123' });
    assert.equal(weak.status, 400);
    assert.equal(weak.body.code, 'WEAK_PASSWORD');
    await register(app, 'Dup@Example.com');
    const dup = await request(app).post('/auth/register').send({ email: 'dup@example.com', password: PASSWORD });
    assert.equal(dup.status, 409);
});

test('register records age and consent, and refuses under-13s without creating an account', async () => {
    const { app, adapter } = setup();
    const year = new Date().getUTCFullYear();
    const adult = await register(app, 'adult@example.com', {
        birth_date: `${year - 30}-01-15`, accept_terms: true, marketing_opt_in: false,
    });
    assert.deepEqual(adult.privacy, { age_status: 'adult', needs_guardian: false });
    const purposes = adapter.consents.filter((c) => c.source === 'signup').map((c) => `${c.purpose}:${c.granted}`);
    assert.deepEqual(purposes, ['terms:true', 'privacy:true', 'marketing_email:false']);
    assert.equal(adapter.consents[0].version, '2026-12-15');

    const teen = await register(app, 'teen@example.com', { birth_date: `${year - 14}-06-01`, accept_terms: true });
    assert.deepEqual(teen.privacy, { age_status: 'minor_pending', needs_guardian: true });

    const child = await request(app).post('/auth/register')
        .send({ email: 'child@example.com', password: PASSWORD, birth_date: `${year - 10}-06-01`, accept_terms: true });
    assert.equal(child.status, 403);
    assert.equal(child.body.code, 'TOO_YOUNG');
    assert.equal(await adapter.getUserByEmail('child@example.com'), null);

    const noTerms = await request(app).post('/auth/register')
        .send({ email: 'noterms@example.com', password: PASSWORD, birth_date: `${year - 30}-01-15` });
    assert.equal(noTerms.status, 400);
    assert.equal(noTerms.body.code, 'TERMS_REQUIRED');

    const badDate = await request(app).post('/auth/register')
        .send({ email: 'bad@example.com', password: PASSWORD, birth_date: '2001-02-30', accept_terms: true });
    assert.equal(badDate.status, 400);

    // Older apps that send neither still work; the account is asked later
    const legacy = await register(app, 'legacy@example.com');
    assert.deepEqual(legacy.privacy, { age_status: 'unknown', needs_guardian: false });
});

test('register never creates an admin', async () => {
    const { app } = setup();
    const body = await register(app, 'a@example.com', { role: 'admin' });
    assert.equal(body.user.role, 'student');
});

test('login gives the same answer for a wrong password and an unknown email', async () => {
    const { app } = setup();
    await register(app);
    const wrong = await request(app).post('/auth/login').send({ email: 'abebe@example.com', password: 'nope nope nope' });
    const unknown = await request(app).post('/auth/login').send({ email: 'nobody@example.com', password: 'nope nope nope' });
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.deepEqual(wrong.body, unknown.body);
});

test('ten failed sign-ins lock the account for a while', async () => {
    const { app, adapter } = setup();
    await register(app);
    for (let i = 0; i < 10; i++) {
        await request(app).post('/auth/login').send({ email: 'abebe@example.com', password: 'wrong password!' });
    }
    const locked = await request(app).post('/auth/login').send({ email: 'abebe@example.com', password: PASSWORD });
    assert.equal(locked.status, 429);
    assert.equal(locked.body.code, 'ACCOUNT_LOCKED');
    assert.ok(adapter.audit.some((e) => e.action === 'auth.account_locked'));
});

test('suspended accounts cannot sign in and their tokens stop working', async () => {
    const { app, adapter } = setup();
    const { accessToken } = await register(app);
    const user = [...adapter.users.values()][0];
    user.status = 'suspended';
    const login = await request(app).post('/auth/login').send({ email: user.email, password: PASSWORD });
    assert.equal(login.status, 403);
    const me = await request(app).get('/auth/me').set('Authorization', `Bearer ${accessToken}`);
    assert.equal(me.status, 401);
    assert.equal(me.body.code, 'ACCOUNT_DISABLED');
});

test('refresh rotates the token, and reusing an old one ends the whole session', async () => {
    const { app, adapter } = setup({ session: { refreshGraceMs: 0 } });
    const first = await register(app);
    const second = await request(app).post('/auth/refresh').send({ refreshToken: first.refreshToken });
    assert.equal(second.status, 200);
    assert.notEqual(second.body.refreshToken, first.refreshToken);

    const replay = await request(app).post('/auth/refresh').send({ refreshToken: first.refreshToken });
    assert.equal(replay.status, 401);
    assert.equal(replay.body.code, 'REFRESH_REUSED');
    assert.ok(adapter.audit.some((e) => e.action === 'auth.refresh_reuse_detected'));

    const afterTheft = await request(app).post('/auth/refresh').send({ refreshToken: second.body.refreshToken });
    assert.equal(afterTheft.status, 401, 'the newest token in the family is revoked too');
    const me = await request(app).get('/auth/me').set('Authorization', `Bearer ${second.body.accessToken}`);
    assert.equal(me.status, 401);
    assert.equal(me.body.code, 'SESSION_REVOKED');
});

test('two refreshes at the same moment are not treated as theft', async () => {
    const { app } = setup();
    const first = await register(app);
    const a = await request(app).post('/auth/refresh').send({ refreshToken: first.refreshToken });
    const b = await request(app).post('/auth/refresh').send({ refreshToken: first.refreshToken });
    assert.equal(a.status, 200);
    assert.equal(b.status, 401);
    assert.equal(b.body.code, 'REFRESH_SUPERSEDED');
    const still = await request(app).post('/auth/refresh').send({ refreshToken: a.body.refreshToken });
    assert.equal(still.status, 200);
});

test('a session ends at its absolute lifetime even if it keeps refreshing', async () => {
    const { app } = setup({ session: { sessionAbsoluteMs: 50 } });
    const first = await register(app);
    await new Promise((r) => setTimeout(r, 80));
    const res = await request(app).post('/auth/refresh').send({ refreshToken: first.refreshToken });
    assert.equal(res.status, 401);
});

test('logout ends only this session; logout-all ends every session', async () => {
    const { app } = setup();
    const a = await register(app);
    const b = (await request(app).post('/auth/login').send({ email: 'abebe@example.com', password: PASSWORD })).body;
    await request(app).post('/auth/logout').send({ refreshToken: a.refreshToken }).expect(200);
    await request(app).get('/auth/me').set('Authorization', `Bearer ${a.accessToken}`).expect(401);
    await request(app).get('/auth/me').set('Authorization', `Bearer ${b.accessToken}`).expect(200);
    const c = (await request(app).post('/auth/login').send({ email: 'abebe@example.com', password: PASSWORD })).body;
    await request(app).post('/auth/logout-all').set('Authorization', `Bearer ${c.accessToken}`).expect(200);
    await request(app).get('/auth/me').set('Authorization', `Bearer ${b.accessToken}`).expect(401);
});

test('the old x-auth-token header and malformed bearer headers are refused', async () => {
    const { app } = setup();
    const { accessToken } = await register(app);
    await request(app).get('/auth/me').set('x-auth-token', accessToken).expect(401);
    await request(app).get('/auth/me').set('Authorization', accessToken).expect(401);
});

test('cookie sessions: HttpOnly cookies, CSRF on writes, origin check on refresh', async () => {
    const { app } = setup();
    await register(app);
    const login = await request(app).post('/auth/login').set('X-Auth-Delivery', 'cookie').set('Origin', ORIGIN)
        .send({ email: 'abebe@example.com', password: PASSWORD });
    assert.equal(login.status, 200);
    assert.equal(login.body.accessToken, undefined, 'tokens are not in the body');
    assert.equal(login.body.refreshToken, undefined);
    assert.ok(login.body.csrfToken);
    const setCookies = login.headers['set-cookie'].join('\n');
    assert.match(setCookies, /axm_at=[^;]+;.*HttpOnly/);
    assert.match(setCookies, /axm_rt=[^;]+;.*Path=\/auth;.*HttpOnly.*SameSite=Strict/);
    const jar = cookieJar(login);

    await request(app).get('/auth/me').set('Cookie', jar).expect(200);
    const noCsrf = await request(app).post('/auth/logout-all').set('Cookie', jar);
    assert.equal(noCsrf.status, 403);
    assert.equal(noCsrf.body.code, 'CSRF_FAILED');

    const badOrigin = await request(app).post('/auth/refresh').set('Cookie', jar).set('Origin', 'https://evil.example');
    assert.equal(badOrigin.status, 403);
    const refreshed = await request(app).post('/auth/refresh').set('Cookie', jar).set('Origin', ORIGIN);
    assert.equal(refreshed.status, 200);
    assert.ok(refreshed.body.csrfToken);
    const jar2 = cookieJar(refreshed);
    await request(app).post('/auth/logout-all').set('Cookie', jar2).set('X-CSRF-Token', refreshed.body.csrfToken).expect(200);
});

test('two-step verification: set up, sign in with a code, block replays, use a recovery code once', async () => {
    const { app, adapter } = setup();
    const reg = await register(app);
    const auth = { Authorization: `Bearer ${reg.accessToken}` };
    const setupRes = await request(app).post('/auth/mfa/totp/setup').set(auth).expect(200);
    assert.match(setupRes.body.otpauthUrl, /^otpauth:\/\/totp\//);
    const stored = adapter.factors.get(reg.user.id);
    assert.ok(!stored.secret_enc.includes(setupRes.body.secret), 'the secret is stored encrypted');

    await request(app).post('/auth/mfa/totp/confirm').set(auth).send({ code: '000000' }).expect(400);
    const confirm = await request(app).post('/auth/mfa/totp/confirm').set(auth).send({ code: totpNow(setupRes.body.secret) });
    assert.equal(confirm.status, 200, JSON.stringify(confirm.body));
    assert.equal(confirm.body.recoveryCodes.length, 10);
    assert.ok(confirm.body.amr.includes('otp'));

    const login = await request(app).post('/auth/login').send({ email: 'abebe@example.com', password: PASSWORD });
    assert.equal(login.body.mfaRequired, true);
    assert.equal(login.body.accessToken, undefined);

    // The code used to confirm set-up cannot be used again.
    const replay = await request(app).post('/auth/mfa/verify').send({ mfaToken: login.body.mfaToken, code: totpNow(setupRes.body.secret) });
    assert.equal(replay.status, 401);
    const next = await request(app).post('/auth/mfa/verify').send({ mfaToken: login.body.mfaToken, code: totpNow(setupRes.body.secret, 1) });
    assert.equal(next.status, 200, JSON.stringify(next.body));
    assert.deepEqual(next.body.amr.sort(), ['mfa', 'otp', 'pwd']);

    const login2 = await request(app).post('/auth/login').send({ email: 'abebe@example.com', password: PASSWORD });
    const code = confirm.body.recoveryCodes[0].toUpperCase();
    const viaRecovery = await request(app).post('/auth/mfa/verify').send({ mfaToken: login2.body.mfaToken, recoveryCode: code });
    assert.equal(viaRecovery.status, 200);
    assert.equal(viaRecovery.body.recoveryCodesRemaining, 9);
    const login3 = await request(app).post('/auth/login').send({ email: 'abebe@example.com', password: PASSWORD });
    await request(app).post('/auth/mfa/verify').send({ mfaToken: login3.body.mfaToken, recoveryCode: code }).expect(401);

    await request(app).post('/auth/mfa/verify').send({ mfaToken: 'forged', code: '123456' }).expect(401);
});

test('turning two-step verification off needs the password and a code', async () => {
    const { app, adapter } = setup();
    const reg = await register(app);
    const auth = { Authorization: `Bearer ${reg.accessToken}` };
    const { secret } = (await request(app).post('/auth/mfa/totp/setup').set(auth)).body;
    const confirm = await request(app).post('/auth/mfa/totp/confirm').set(auth).send({ code: totpNow(secret) });
    const auth2 = { Authorization: `Bearer ${confirm.body.accessToken}` };
    await request(app).post('/auth/mfa/disable').set(auth2).send({ password: 'wrong wrong wrong', code: totpNow(secret, 1) }).expect(401);
    const off = await request(app).post('/auth/mfa/disable').set(auth2).send({ password: PASSWORD, code: totpNow(secret, 1) });
    assert.equal(off.status, 200, JSON.stringify(off.body));
    assert.equal(adapter.factors.size, 0);
    await request(app).get('/auth/me').set(auth2).expect(401); // other sessions were ended
});

test('email verification codes are single-use and limited to five guesses', async () => {
    const { app, adapter } = setup();
    const reg = await register(app);
    const auth = { Authorization: `Bearer ${reg.accessToken}` };
    for (let i = 0; i < 5; i++) await request(app).post('/auth/verify-email').set(auth).send({ code: '000000' }).expect(400);
    await request(app).post('/auth/verify-email').set(auth).send({ code: adapter.lastEmailCode }).expect(400);
    await request(app).post('/auth/resend-verification').set(auth).expect(200);
    await request(app).post('/auth/verify-email').set(auth).send({ code: adapter.lastEmailCode }).expect(200);
    assert.equal([...adapter.users.values()][0].is_email_verified, true);
});

test('password reset: same answer for unknown emails, policy applies, sessions end', async () => {
    const { app, sent } = setup();
    const reg = await register(app);
    const unknown = await request(app).post('/auth/forgot-password').send({ email: 'nobody@example.com' });
    const known = await request(app).post('/auth/forgot-password').send({ email: 'abebe@example.com' });
    assert.deepEqual(unknown.body, known.body);
    const token = new URL(sent.at(-1).resetUrl).searchParams.get('token');
    await request(app).post('/auth/reset-password').send({ token, password: 'password123' }).expect(400);
    await request(app).post('/auth/reset-password').send({ token, password: 'a new long passphrase' }).expect(200);
    await request(app).post('/auth/reset-password').send({ token, password: 'another long passphrase' }).expect(400);
    await request(app).get('/auth/me').set('Authorization', `Bearer ${reg.accessToken}`).expect(401);
    await request(app).post('/auth/login').send({ email: 'abebe@example.com', password: 'a new long passphrase' }).expect(200);
});

test('change password keeps this device signed in and signs out the others', async () => {
    const { app } = setup();
    const a = await register(app);
    const b = (await request(app).post('/auth/login').send({ email: 'abebe@example.com', password: PASSWORD })).body;
    const res = await request(app).patch('/auth/change-password').set('Authorization', `Bearer ${a.accessToken}`)
        .send({ currentPassword: PASSWORD, newPassword: 'a brand new passphrase' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    await request(app).get('/auth/me').set('Authorization', `Bearer ${res.body.accessToken}`).expect(200);
    await request(app).get('/auth/me').set('Authorization', `Bearer ${b.accessToken}`).expect(401);
});

test('social sign-in: the code only works once, in the browser that started it', async () => {
    const profile = { id: 'g-1', provider: 'google', emails: [{ value: 'new@example.com' }], displayName: 'New Person', _json: { email_verified: true } };
    const plugin = {
        name: 'google',
        registerStrategy() {},
        registerRoutes(router, passport, cb) { router.get('/google/callback', (req, res) => cb.onSuccess(profile, res, req)); },
    };
    const { app } = setup({ plugins: [plugin] });
    const cb = await request(app).get('/auth/google/callback');
    assert.equal(cb.status, 302);
    const code = new URL(cb.headers.location).searchParams.get('code');
    const binding = cookieJar(cb);
    assert.ok(cb.headers.location.startsWith(`${ORIGIN}/oauth-success?code=`));
    assert.match(cb.headers['set-cookie'].join(';'), /axm_ob=.*Path=\/auth\/oauth.*HttpOnly/);

    // A stolen code without the browser's binding cookie is useless, and the attempt burns it.
    const stolen = await request(app).post('/auth/oauth/exchange').set('Origin', ORIGIN).send({ code });
    assert.equal(stolen.status, 401);

    const cb2 = await request(app).get('/auth/google/callback');
    const code2 = new URL(cb2.headers.location).searchParams.get('code');
    const ok = await request(app).post('/auth/oauth/exchange').set('Origin', ORIGIN).set('Cookie', cookieJar(cb2)).send({ code: code2 });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.ok(ok.body.csrfToken);
    assert.deepEqual(ok.body.amr, ['fed']);
    await request(app).post('/auth/oauth/exchange').set('Origin', ORIGIN).set('Cookie', cookieJar(cb2)).send({ code: code2 }).expect(401);
    assert.ok(binding.length);
});

test('social sign-in does not link to an existing account when the provider has not verified the email', async () => {
    const profile = { id: 'g-2', provider: 'google', emails: [{ value: 'abebe@example.com' }], _json: { email_verified: false } };
    const plugin = {
        name: 'google', registerStrategy() {},
        registerRoutes(router, passport, cb) { router.get('/google/callback', (req, res) => cb.onSuccess(profile, res, req)); },
    };
    const { app, adapter } = setup({ plugins: [plugin] });
    await register(app);
    const cb = await request(app).get('/auth/google/callback');
    assert.match(cb.headers.location, /error=oauth_email_unverified/);
    assert.equal(adapter.accounts.size, 0);
});

test('a new account is reported to onRegistered, and a failing hook does not fail registration', async () => {
    const seen = [];
    const { app } = setup({ onRegistered: async (user, info) => seen.push({ user, info }) });
    await register(app, 'hook@example.com');
    await new Promise((r) => setImmediate(r));
    assert.equal(seen.length, 1);
    assert.equal(seen[0].user.email, 'hook@example.com');
    assert.equal(seen[0].info.method, 'password');
    assert.ok(!('password_hash' in seen[0].user));

    const failing = setup({ onRegistered: async () => { throw new Error('queue down'); } });
    await register(failing.app, 'hook2@example.com');
});
