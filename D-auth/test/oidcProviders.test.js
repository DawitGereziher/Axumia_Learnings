const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');

const { AuthManager } = require('../core/AuthManager');
const MemoryAdapter = require('./support/MemoryAdapter');
const ApplePlugin = require('../plugins/ApplePlugin');
const MicrosoftPlugin = require('../plugins/MicrosoftPlugin');
const GooglePlugin = require('../plugins/GooglePlugin');
const { createJwksCache, verifyIdToken } = require('../utils/oidc');

const ORIGIN = 'https://app.example.com';
const ENV = {
    NODE_ENV: 'test',
    JWT_SECRET: 's'.repeat(48),
    ENCRYPTION_KEY: 'cd'.repeat(32),
    FRONTEND_URL: ORIGIN,
    PASSWORD_BREACH_CHECK: 'false',
};
const APPLE_CLIENT_ID = 'com.axumia.signin';
const MS_CLIENT_ID = '11111111-2222-3333-4444-555555555555';
const WORK_TENANT = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

// ── Keys and a fake provider ─────────────────────────────────────────────────

function appleP8() {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    return { pem: privateKey.export({ type: 'pkcs8', format: 'pem' }), publicKey };
}

function rsaSigner(kid = 'key-1') {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk = { ...publicKey.export({ format: 'jwk' }), kid, use: 'sig', alg: 'RS256' };
    return {
        jwk,
        sign: (claims, opts = {}) => jwt.sign(claims, privateKey, { algorithm: 'RS256', keyid: kid, expiresIn: '10m', ...opts }),
    };
}

/** A fetch that serves a JWKS and a token endpoint, and records every call. */
function fakeProvider({ keysUrl, tokenUrl, jwks, tokenResponse }) {
    const calls = [];
    const fetchImpl = async (url, init = {}) => {
        calls.push({ url, init });
        if (url === keysUrl) return { ok: true, status: 200, json: async () => ({ keys: jwks }) };
        if (url === tokenUrl) {
            const form = Object.fromEntries(new URLSearchParams(init.body));
            const body = await tokenResponse(form);
            return { ok: !body.error, status: body.error ? 400 : 200, json: async () => body };
        }
        return { ok: false, status: 404, json: async () => ({}) };
    };
    return { fetchImpl, calls };
}

function setup(plugins) {
    const adapter = new MemoryAdapter();
    const manager = new AuthManager({
        adapter,
        env: ENV,
        appName: 'Axumia',
        cors: { origin: [ORIGIN], credentials: true },
        emailService: { sendVerificationEmail: async () => {}, sendPasswordResetEmail: async () => {} },
        plugins,
    });
    const app = express();
    app.set('trust proxy', 1);
    app.use('/auth', manager.router);
    return { app, adapter };
}

function cookiePairs(res) {
    return (res.headers['set-cookie'] || []).map((c) => c.split(';')[0]).filter((c) => !c.endsWith('='));
}

// ── Apple client secret ──────────────────────────────────────────────────────

test('Apple client secret is an ES256 JWT with team id, key id and Services ID', () => {
    const { pem, publicKey } = appleP8();
    const escaped = pem.trim().replace(/\n/g, '\\n'); // as stored in a one-line environment variable
    const now = Date.UTC(2026, 11, 16, 12, 0, 0);
    const secret = ApplePlugin.createAppleClientSecret({ teamId: 'TEAM123456', keyId: 'KEY1234567', clientId: APPLE_CLIENT_ID, privateKey: escaped, now });

    const { header, payload } = jwt.decode(secret, { complete: true });
    assert.equal(header.alg, 'ES256');
    assert.equal(header.kid, 'KEY1234567');
    assert.equal(payload.iss, 'TEAM123456');
    assert.equal(payload.sub, APPLE_CLIENT_ID);
    assert.equal(payload.aud, 'https://appleid.apple.com');
    assert.equal(payload.iat, now / 1000);
    assert.ok(payload.exp > payload.iat && payload.exp - payload.iat <= 15777000);
    // The signature checks out with the public half and is in JOSE (64-byte r||s) form.
    jwt.verify(secret, publicKey, { algorithms: ['ES256'], clockTimestamp: now / 1000 });
    assert.equal(Buffer.from(secret.split('.')[2], 'base64url').length, 64);

    const capped = ApplePlugin.createAppleClientSecret({ teamId: 'T', keyId: 'K', clientId: 'C', privateKey: pem, now, ttlSec: 365 * 24 * 3600 });
    const p = jwt.decode(capped);
    assert.equal(p.exp - p.iat, 15777000);
});

test('Apple private key: PEM, escaped PEM and bare base64 body are read; other keys are refused', () => {
    const { pem } = appleP8();
    const body = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
    for (const form of [pem, pem.trim().replace(/\n/g, '\\n'), `"${pem.trim().replace(/\n/g, '\\n')}"`, body]) {
        assert.equal(ApplePlugin.normalizePrivateKey(form).asymmetricKeyType, 'ec');
    }
    const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
    assert.throws(() => ApplePlugin.normalizePrivateKey(rsa), /P-256/);
    assert.throws(() => ApplePlugin.normalizePrivateKey(''), /empty/);
});

test('ApplePlugin with a broken key stays off instead of crashing the server', () => {
    const errors = [];
    const orig = console.error;
    console.error = (...a) => errors.push(a.join(' '));
    try {
        const plugin = new ApplePlugin({ clientID: APPLE_CLIENT_ID, teamID: 'T', keyID: 'K', privateKey: 'not a key', callbackURL: 'https://api.example.com/auth/apple/callback' });
        assert.equal(plugin.isConfigured(), false);
    } finally {
        console.error = orig;
    }
    assert.match(errors.join('\n'), /Apple sign-in is off/);
});

// ── ID token verification ────────────────────────────────────────────────────

test('ID tokens are checked against the JWKS: signature, issuer, audience, nonce, expiry, key id', async () => {
    const signer = rsaSigner('apple-1');
    const other = rsaSigner('apple-1'); // same kid, different key
    const keysUrl = 'https://appleid.apple.com/auth/keys';
    const { fetchImpl, calls } = fakeProvider({ keysUrl, jwks: [signer.jwk] });
    const jwks = createJwksCache(keysUrl, { fetchImpl });
    const opts = { jwks, audience: APPLE_CLIENT_ID, issuer: 'https://appleid.apple.com', nonce: 'n-1' };
    const good = { iss: 'https://appleid.apple.com', aud: APPLE_CLIENT_ID, sub: '000123.abc', nonce: 'n-1', email: 'x@privaterelay.appleid.com' };

    const claims = await verifyIdToken(signer.sign(good), opts);
    assert.equal(claims.sub, '000123.abc');

    await assert.rejects(verifyIdToken(signer.sign({ ...good, aud: 'com.other' }), opts), /audience/);
    await assert.rejects(verifyIdToken(signer.sign({ ...good, iss: 'https://evil.example' }), opts), /issuer/);
    await assert.rejects(verifyIdToken(signer.sign({ ...good, nonce: 'other' }), opts), /nonce/);
    await assert.rejects(verifyIdToken(signer.sign(good, { expiresIn: -120 }), opts), /expired/);
    await assert.rejects(verifyIdToken(other.sign(good), opts), /signature/);
    await assert.rejects(verifyIdToken(signer.sign(good, { keyid: 'unknown' }), opts), /unknown key/);
    const hs = jwt.sign(good, 'secret', { algorithm: 'HS256', keyid: 'apple-1' });
    await assert.rejects(verifyIdToken(hs, opts), /algorithm/);
    // Keys are cached: one JWKS request for all of the above.
    assert.equal(calls.filter((c) => c.url === keysUrl).length, 1);
});

test('A rotated signing key is picked up by refetching the JWKS', async () => {
    const first = rsaSigner('k1');
    const second = rsaSigner('k2');
    let served = [first.jwk];
    let t = 0;
    const keysUrl = 'https://login.example/keys';
    const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ keys: served }) });
    const jwks = createJwksCache(keysUrl, { fetchImpl, now: () => t });
    await jwks.getKey('k1');
    served = [first.jwk, second.jwk];
    t = 60 * 1000;
    assert.ok(await jwks.getKey('k2'));
});

// ── Microsoft profile mapping ────────────────────────────────────────────────

test('Microsoft claims map to a profile; only personal accounts or xms_edov make the address verified', () => {
    const map = MicrosoftPlugin.profileFromMicrosoftClaims;
    const personal = map({ sub: 's1', tid: MicrosoftPlugin.CONSUMERS_TENANT_ID, email: 'abebe@outlook.com', name: 'Abebe Kebede Bekele' });
    assert.equal(personal.id, 's1');
    assert.equal(personal.provider, 'microsoft');
    assert.deepEqual(personal.emails, [{ value: 'abebe@outlook.com' }]);
    assert.equal(personal.displayName, 'Abebe Kebede Bekele');
    assert.deepEqual(personal.name, { givenName: 'Abebe', familyName: 'Kebede Bekele' });
    assert.equal(personal._json.email_verified, true);

    const work = map({ sub: 's2', tid: WORK_TENANT, email: 'aster@contoso.com', name: 'Aster' });
    assert.equal(work._json.email_verified, false);
    assert.equal(map({ sub: 's2', tid: WORK_TENANT, email: 'aster@contoso.com', xms_edov: true })._json.email_verified, true);
    assert.equal(map({ sub: 's2', tid: WORK_TENANT, email: 'aster@contoso.com', xms_edov: '1' })._json.email_verified, true);

    // No email claim: preferred_username when it is an address, never verified for work accounts.
    const upn = map({ sub: 's3', tid: WORK_TENANT, preferred_username: 'chala@contoso.onmicrosoft.com', xms_edov: true, given_name: 'Chala', family_name: 'Tadesse' });
    assert.deepEqual(upn.emails, [{ value: 'chala@contoso.onmicrosoft.com' }]);
    assert.equal(upn._json.email_verified, false);
    assert.deepEqual(upn.name, { givenName: 'Chala', familyName: 'Tadesse' });

    const none = map({ sub: 's4', tid: WORK_TENANT, preferred_username: '+251911000000' });
    assert.deepEqual(none.emails, []);
});

test('Microsoft accepts only v2 issuers of the configured tenant', () => {
    const mk = (tenant) => new MicrosoftPlugin({ clientID: MS_CLIENT_ID, clientSecret: 'x', tenant, callbackURL: 'https://api.example.com/auth/microsoft/callback' });
    const iss = (tid) => ({ tid, iss: `https://login.microsoftonline.com/${tid}/v2.0` });
    const consumer = MicrosoftPlugin.CONSUMERS_TENANT_ID;
    assert.equal(mk().issuerOk(iss(WORK_TENANT)), true);
    assert.equal(mk().issuerOk({ tid: WORK_TENANT, iss: `https://sts.windows.net/${WORK_TENANT}/` }), false);
    assert.equal(mk().issuerOk({ tid: WORK_TENANT, iss: `https://login.microsoftonline.com/${consumer}/v2.0` }), false);
    assert.equal(mk('consumers').issuerOk(iss(WORK_TENANT)), false);
    assert.equal(mk('consumers').issuerOk(iss(consumer)), true);
    assert.equal(mk('organizations').issuerOk(iss(consumer)), false);
    assert.equal(mk(WORK_TENANT).issuerOk(iss(WORK_TENANT)), true);
    assert.equal(mk(WORK_TENANT).issuerOk(iss('bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee')), false);
});

// ── Full flows through AuthManager ───────────────────────────────────────────

function applePluginWith(signer, { onToken } = {}) {
    const { pem, publicKey } = appleP8();
    const provider = fakeProvider({
        keysUrl: 'https://appleid.apple.com/auth/keys',
        tokenUrl: 'https://appleid.apple.com/auth/token',
        jwks: [signer.jwk],
        tokenResponse: async (form) => {
            if (onToken) onToken(form, publicKey);
            return { access_token: 'a', token_type: 'Bearer', id_token: provider.nextIdToken };
        },
    });
    const plugin = new ApplePlugin({
        clientID: APPLE_CLIENT_ID, teamID: 'TEAM123456', keyID: 'KEY1234567', privateKey: pem.replace(/\n/g, '\\n'),
        callbackURL: 'https://api.example.com/auth/apple/callback', fetchImpl: provider.fetchImpl,
    });
    return { plugin, provider };
}

test('Apple: redirect with form_post, POST callback with urlencoded body, new account named from the user field', async () => {
    const signer = rsaSigner('apple-key');
    let tokenForm = null;
    const { plugin, provider } = applePluginWith(signer, {
        onToken: (form, publicKey) => {
            tokenForm = form;
            jwt.verify(form.client_secret, publicKey, { algorithms: ['ES256'], audience: 'https://appleid.apple.com', issuer: 'TEAM123456', subject: APPLE_CLIENT_ID });
        },
    });
    const { app, adapter } = setup([plugin]);

    const start = await request(app).get('/auth/apple').expect(302);
    const authorize = new URL(start.headers.location);
    assert.equal(authorize.origin + authorize.pathname, 'https://appleid.apple.com/auth/authorize');
    assert.equal(authorize.searchParams.get('response_mode'), 'form_post');
    assert.equal(authorize.searchParams.get('response_type'), 'code');
    assert.equal(authorize.searchParams.get('scope'), 'name email');
    assert.equal(authorize.searchParams.get('client_id'), APPLE_CLIENT_ID);
    assert.equal(authorize.searchParams.get('redirect_uri'), 'https://api.example.com/auth/apple/callback');
    const stateCookie = start.headers['set-cookie'].join(';');
    assert.match(stateCookie, /__Secure-axm_oidc_apple=.*Path=\/auth\/apple\/callback.*HttpOnly.*Secure.*SameSite=None/);

    provider.nextIdToken = signer.sign({
        iss: 'https://appleid.apple.com', aud: APPLE_CLIENT_ID, sub: '001234.apple', nonce: authorize.searchParams.get('nonce'),
        email: 'abc123@privaterelay.appleid.com', email_verified: 'true', is_private_email: 'true',
    });
    const cb = await request(app).post('/auth/apple/callback')
        .set('Cookie', cookiePairs(start))
        .set('Origin', 'https://appleid.apple.com')
        .type('form')
        .send({ state: authorize.searchParams.get('state'), code: 'apple-code', user: JSON.stringify({ name: { firstName: 'Selam', lastName: 'Bekele' }, email: 'ignored@example.com' }) })
        .expect(302);
    assert.ok(cb.headers.location.startsWith(`${ORIGIN}/oauth-success?code=`), cb.headers.location);
    assert.equal(tokenForm.code, 'apple-code');
    assert.equal(tokenForm.grant_type, 'authorization_code');
    assert.equal(tokenForm.redirect_uri, 'https://api.example.com/auth/apple/callback');

    const user = await adapter.getUserByEmail('abc123@privaterelay.appleid.com');
    assert.equal(user.first_name, 'Selam');
    assert.equal(user.last_name, 'Bekele');
    assert.equal(user.is_email_verified, true);
    assert.equal(await adapter.getUserByProvider('apple', '001234.apple'), user.id);

    // The browser that finished the flow redeems the code with its binding cookie.
    const code = new URL(cb.headers.location).searchParams.get('code');
    const ex = await request(app).post('/auth/oauth/exchange').set('Origin', ORIGIN).set('Cookie', cookiePairs(cb)).send({ code }).expect(200);
    assert.equal(ex.body.user.email, 'abc123@privaterelay.appleid.com');
});

test('Apple: a later sign-in without email or user field finds the linked account', async () => {
    const signer = rsaSigner('apple-key');
    const { plugin, provider } = applePluginWith(signer);
    const { app, adapter } = setup([plugin]);
    const existing = await adapter.createUser({ email: 'selam@example.com', first_name: 'Selam', role: 'student', is_email_verified: true });
    await adapter.linkAccount(existing.id, 'apple', '001234.apple');

    const start = await request(app).get('/auth/apple');
    const q = new URL(start.headers.location).searchParams;
    provider.nextIdToken = signer.sign({ iss: 'https://appleid.apple.com', aud: APPLE_CLIENT_ID, sub: '001234.apple', nonce: q.get('nonce') });
    const cb = await request(app).post('/auth/apple/callback').set('Cookie', cookiePairs(start)).type('form').send({ state: q.get('state'), code: 'c' });
    assert.ok(cb.headers.location.startsWith(`${ORIGIN}/oauth-success?code=`), cb.headers.location);
});

test('Apple: wrong state, missing state cookie, cancel and a bad ID token go back to /login with an error', async () => {
    const signer = rsaSigner('apple-key');
    const { plugin, provider } = applePluginWith(signer);
    const { app, adapter } = setup([plugin]);
    const warn = console.warn;
    console.warn = () => {};
    try {
        const start = await request(app).get('/auth/apple');
        const q = new URL(start.headers.location).searchParams;
        provider.nextIdToken = signer.sign({ iss: 'https://appleid.apple.com', aud: APPLE_CLIENT_ID, sub: 's', nonce: q.get('nonce'), email: 'a@b.co' });

        const wrongState = await request(app).post('/auth/apple/callback').set('Cookie', cookiePairs(start)).type('form').send({ state: 'nope', code: 'c' });
        assert.equal(wrongState.headers.location, `${ORIGIN}/login?error=oauth_failed`);
        const noCookie = await request(app).post('/auth/apple/callback').type('form').send({ state: q.get('state'), code: 'c' });
        assert.equal(noCookie.headers.location, `${ORIGIN}/login?error=oauth_failed`);
        const cancelled = await request(app).post('/auth/apple/callback').set('Cookie', cookiePairs(start)).type('form').send({ state: q.get('state'), error: 'user_cancelled_authorize' });
        assert.equal(cancelled.headers.location, `${ORIGIN}/login?error=oauth_failed`);

        provider.nextIdToken = signer.sign({ iss: 'https://appleid.apple.com', aud: APPLE_CLIENT_ID, sub: 's', nonce: 'replayed', email: 'a@b.co' });
        const badNonce = await request(app).post('/auth/apple/callback').set('Cookie', cookiePairs(start)).type('form').send({ state: q.get('state'), code: 'c' });
        assert.equal(badNonce.headers.location, `${ORIGIN}/login?error=oauth_failed`);
        assert.equal(adapter.users.size, 0);
    } finally {
        console.warn = warn;
    }
});

test('Microsoft: code flow with PKCE; the mobile app redeems the code with its verifier and gets tokens in the body', async () => {
    const signer = rsaSigner('ms-key');
    let tokenForm = null;
    const tokenUrl = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
    const provider = fakeProvider({
        keysUrl: 'https://login.microsoftonline.com/common/discovery/v2.0/keys',
        tokenUrl,
        jwks: [signer.jwk],
        tokenResponse: async (form) => { tokenForm = form; return { id_token: provider.nextIdToken, access_token: 'a' }; },
    });
    const plugin = new MicrosoftPlugin({ clientID: MS_CLIENT_ID, clientSecret: 'ms-secret', callbackURL: 'https://api.example.com/auth/microsoft/callback', fetchImpl: provider.fetchImpl });
    const { app, adapter } = setup([plugin]);

    const verifier = crypto.randomBytes(32).toString('base64url');
    await request(app).get('/auth/microsoft?app_verifier=short').expect(400);
    const start = await request(app).get(`/auth/microsoft?app_verifier=${verifier}`).expect(302);
    const authorize = new URL(start.headers.location);
    assert.equal(authorize.origin + authorize.pathname, 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize');
    assert.equal(authorize.searchParams.get('scope'), 'openid profile email');
    assert.equal(authorize.searchParams.get('code_challenge_method'), 'S256');
    assert.match(start.headers['set-cookie'].join(';'), /axm_oidc_microsoft=.*Path=\/auth\/microsoft\/callback.*HttpOnly.*SameSite=Lax/);

    provider.nextIdToken = signer.sign({
        iss: `https://login.microsoftonline.com/${MicrosoftPlugin.CONSUMERS_TENANT_ID}/v2.0`, tid: MicrosoftPlugin.CONSUMERS_TENANT_ID,
        aud: MS_CLIENT_ID, sub: 'ms-sub-1', nonce: authorize.searchParams.get('nonce'), email: 'dawit@outlook.com', name: 'Dawit Alemu',
    });
    const cb = await request(app).get(`/auth/microsoft/callback?code=ms-code&state=${authorize.searchParams.get('state')}`)
        .set('Cookie', cookiePairs(start)).expect(302);
    // App mode ends on the API's own page, which the web view intercepts; the website never gets the code.
    assert.ok(cb.headers.location.startsWith('/auth/oauth/app-complete?code='), cb.headers.location);
    await request(app).get(cb.headers.location).expect(200).expect('Cache-Control', 'no-store');
    // PKCE: the token request carries the verifier whose hash went to the authorize request.
    assert.equal(crypto.createHash('sha256').update(tokenForm.code_verifier).digest('base64url'), authorize.searchParams.get('code_challenge'));
    assert.equal(tokenForm.client_secret, 'ms-secret');
    // App mode sets no binding cookie: the browser cannot redeem this code.
    assert.equal(cookiePairs(cb).some((c) => c.includes('axm_ob')), false);

    const code = new URL(cb.headers.location, 'https://api.example.com').searchParams.get('code');
    await request(app).post('/auth/oauth/exchange').send({ code, verifier: crypto.randomBytes(32).toString('base64url') }).expect(401);

    // A fresh sign-in, redeemed with the right verifier (each code works once).
    const start2 = await request(app).get(`/auth/microsoft?app_verifier=${verifier}`);
    const a2 = new URL(start2.headers.location).searchParams;
    provider.nextIdToken = signer.sign({
        iss: `https://login.microsoftonline.com/${MicrosoftPlugin.CONSUMERS_TENANT_ID}/v2.0`, tid: MicrosoftPlugin.CONSUMERS_TENANT_ID,
        aud: MS_CLIENT_ID, sub: 'ms-sub-1', nonce: a2.get('nonce'), email: 'dawit@outlook.com', name: 'Dawit Alemu',
    });
    const cb2 = await request(app).get(`/auth/microsoft/callback?code=c2&state=${a2.get('state')}`).set('Cookie', cookiePairs(start2));
    const code2 = new URL(cb2.headers.location, 'https://api.example.com').searchParams.get('code');
    const ex = await request(app).post('/auth/oauth/exchange').set('Cookie', cookiePairs(cb2)).send({ code: code2 }).expect(401);
    assert.equal(ex.body.code, 'OAUTH_CODE_INVALID');

    const start3 = await request(app).get(`/auth/microsoft?app_verifier=${verifier}`);
    const a3 = new URL(start3.headers.location).searchParams;
    provider.nextIdToken = signer.sign({
        iss: `https://login.microsoftonline.com/${MicrosoftPlugin.CONSUMERS_TENANT_ID}/v2.0`, tid: MicrosoftPlugin.CONSUMERS_TENANT_ID,
        aud: MS_CLIENT_ID, sub: 'ms-sub-1', nonce: a3.get('nonce'), email: 'dawit@outlook.com',
    });
    const cb3 = await request(app).get(`/auth/microsoft/callback?code=c3&state=${a3.get('state')}`).set('Cookie', cookiePairs(start3));
    const code3 = new URL(cb3.headers.location, 'https://api.example.com').searchParams.get('code');
    const ok = await request(app).post('/auth/oauth/exchange').send({ code: code3, verifier }).expect(200);
    assert.ok(ok.body.accessToken && ok.body.refreshToken, 'tokens in the body for the app');
    assert.equal(ok.body.user.email, 'dawit@outlook.com');
    assert.equal(ok.body.user.first_name, 'Dawit');
    assert.equal((await adapter.getUserByEmail('dawit@outlook.com')).is_email_verified, true);
});

test('Microsoft: an unverified work address is not linked to an existing account, and new ones must confirm it', async () => {
    const signer = rsaSigner('ms-key');
    const provider = fakeProvider({
        keysUrl: 'https://login.microsoftonline.com/common/discovery/v2.0/keys',
        tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
        jwks: [signer.jwk],
        tokenResponse: async () => ({ id_token: provider.nextIdToken }),
    });
    const plugin = new MicrosoftPlugin({ clientID: MS_CLIENT_ID, clientSecret: 'x', callbackURL: 'https://api.example.com/auth/microsoft/callback', fetchImpl: provider.fetchImpl });
    const { app, adapter } = setup([plugin]);
    await adapter.createUser({ email: 'victim@example.com', first_name: 'V', role: 'student', is_email_verified: true });

    async function signIn(sub, email) {
        const start = await request(app).get('/auth/microsoft');
        const q = new URL(start.headers.location).searchParams;
        provider.nextIdToken = signer.sign({ iss: `https://login.microsoftonline.com/${WORK_TENANT}/v2.0`, tid: WORK_TENANT, aud: MS_CLIENT_ID, sub, nonce: q.get('nonce'), email });
        return request(app).get(`/auth/microsoft/callback?code=c&state=${q.get('state')}`).set('Cookie', cookiePairs(start));
    }
    const takeover = await signIn('attacker', 'victim@example.com');
    assert.equal(takeover.headers.location, `${ORIGIN}/login?error=oauth_email_unverified`);

    const fresh = await signIn('worker', 'new.worker@contoso.com');
    assert.ok(fresh.headers.location.startsWith(`${ORIGIN}/oauth-success?code=`));
    assert.equal((await adapter.getUserByEmail('new.worker@contoso.com')).is_email_verified, false);
});

test('GET /auth/providers lists which social sign-ins are on', async () => {
    const { pem } = appleP8();
    const plugins = [
        new GooglePlugin({ clientID: 'real-id.apps.googleusercontent.com', clientSecret: 'x', callbackURL: 'http://localhost/auth/google/callback' }),
        new MicrosoftPlugin({ clientID: MS_CLIENT_ID, clientSecret: 'x', callbackURL: 'http://localhost/auth/microsoft/callback' }),
        new ApplePlugin({ clientID: APPLE_CLIENT_ID, teamID: 'T', keyID: 'K', privateKey: pem, callbackURL: 'https://api.example.com/auth/apple/callback' }),
    ];
    const { app } = setup(plugins);
    const res = await request(app).get('/auth/providers').expect(200);
    assert.deepEqual(res.body, { google: true, facebook: false, microsoft: true, apple: true });

    const { app: none } = setup([]);
    assert.deepEqual((await request(none).get('/auth/providers')).body, { google: false, facebook: false, microsoft: false, apple: false });
});
