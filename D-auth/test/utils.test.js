const test = require('node:test');
const assert = require('node:assert/strict');

const { hotp, verifyTotp, base32Encode, base32Decode, otpauthUri, timeStep } = require('../utils/totp');
const { encrypt, decrypt, deriveKey, safeEqual } = require('../utils/crypto');
const { checkPasswordRules, isBreachedPassword, normalizePassword } = require('../utils/passwordPolicy');
const { issueCsrfToken, verifyCsrfToken } = require('../utils/csrf');
const { cookieNames, parseCookies } = require('../utils/cookies');
const { generateAccessToken, verifyAccessToken } = require('../utils/jwt');
const crypto = require('crypto');

const ENV = { NODE_ENV: 'test', JWT_SECRET: 's'.repeat(48), ENCRYPTION_KEY: 'ab'.repeat(32) };

test('HOTP matches the RFC 4226 test vectors', () => {
    const secret = Buffer.from('12345678901234567890');
    const expected = ['755224', '287082', '359152', '969429', '338314', '254676', '287922', '162583', '399871', '520489'];
    expected.forEach((code, counter) => assert.equal(hotp(secret, counter), code));
});

test('TOTP accepts the current and adjacent step, rejects others, and returns the step used', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890'));
    const now = 59 * 1000; // RFC 6238 time 59 -> counter 1
    assert.equal(verifyTotp(secret, '287082', { nowMs: now }), 1);
    assert.equal(verifyTotp(secret, '359152', { nowMs: now }), 2); // one step ahead, inside the window
    assert.equal(verifyTotp(secret, '969429', { nowMs: now }), null); // two steps ahead
    assert.equal(verifyTotp(secret, 'abcdef', { nowMs: now }), null);
    assert.equal(timeStep(now), 1);
});

test('base32 round-trips and the otpauth URI names issuer and account', () => {
    const buf = crypto.randomBytes(20);
    assert.deepEqual(base32Decode(base32Encode(buf)), buf);
    const uri = otpauthUri({ secret: 'JBSWY3DPEHPK3PXP', accountName: 'a@b.com', issuer: 'Axumia' });
    assert.match(uri, /^otpauth:\/\/totp\/Axumia:a%40b\.com\?/);
    assert.match(uri, /issuer=Axumia/);
});

test('AES-GCM encryption round-trips and detects tampering', () => {
    const key = deriveKey('mfa-totp', ENV);
    const box = encrypt('JBSWY3DPEHPK3PXP', key);
    assert.equal(decrypt(box, key), 'JBSWY3DPEHPK3PXP');
    const parts = box.split('.');
    parts[3] = Buffer.from('tampered').toString('base64url');
    assert.throws(() => decrypt(parts.join('.'), key));
    assert.throws(() => deriveKey('x', { NODE_ENV: 'production', JWT_SECRET: 'y' }));
    assert.equal(safeEqual('abc', 'abc'), true);
    assert.equal(safeEqual('abc', 'abd'), false);
});

test('password rules follow NIST 800-63B', () => {
    assert.deepEqual(checkPasswordRules('correct horse battery', {}, ENV), []);
    assert.ok(checkPasswordRules('short', {}, ENV).length);
    assert.ok(checkPasswordRules('password123', {}, ENV).some((p) => /common/.test(p)));
    assert.ok(checkPasswordRules('aaaaaaaaaa', {}, ENV).length);
    assert.ok(checkPasswordRules('x'.repeat(65), {}, ENV).length);
    assert.ok(checkPasswordRules('abebe-is-great', { first_name: 'Abebe' }, ENV).some((p) => /name/.test(p)));
    assert.ok(checkPasswordRules('my-axumia-pass', {}, ENV).length);
    assert.ok(checkPasswordRules('ዐ'.repeat(30), {}, ENV).some((p) => /too long/.test(p))); // 30 chars, 90 bytes
    assert.equal(normalizePassword('ﬁne pass'), 'fine pass');
});

test('breached-password check uses k-anonymity and fails open', async () => {
    const pw = 'correct horse battery';
    const sha = crypto.createHash('sha1').update(pw).digest('hex').toUpperCase();
    let asked = null;
    const hit = async (url) => { asked = url; return { ok: true, text: async () => `${sha.slice(5)}:12\r\nABC:1` }; };
    assert.equal(await isBreachedPassword(pw, { fetchImpl: hit }), true);
    assert.ok(asked.endsWith(sha.slice(0, 5)), 'only the 5-character prefix is sent');
    const miss = async () => ({ ok: true, text: async () => 'ABC:1' });
    assert.equal(await isBreachedPassword(pw, { fetchImpl: miss }), false);
    const down = async () => { throw new Error('offline'); };
    assert.equal(await isBreachedPassword(pw, { fetchImpl: down }), null);
});

test('CSRF tokens are bound to the session', () => {
    const t = issueCsrfToken('sid-1', ENV);
    assert.equal(verifyCsrfToken(t, 'sid-1', ENV), true);
    assert.equal(verifyCsrfToken(t, 'sid-2', ENV), false);
    assert.equal(verifyCsrfToken(undefined, 'sid-1', ENV), false);
    assert.equal(verifyCsrfToken('a.b', 'sid-1', ENV), false);
});

test('cookie names use the __Host-/__Secure- prefixes in production', () => {
    assert.deepEqual(cookieNames({ NODE_ENV: 'production' }), { access: '__Host-axm_at', refresh: '__Secure-axm_rt', oauthBinding: '__Secure-axm_ob' });
    assert.equal(cookieNames({ NODE_ENV: 'development' }).access, 'axm_at');
    assert.deepEqual(parseCookies('a=1; b=x%20y; a=2'), { a: '1', b: 'x y' });
});

test('access tokens pin algorithm, issuer and audience and need sid and tv', () => {
    const user = { id: 'u1', email: 'a@b.com', role: 'student', token_version: 3 };
    const token = generateAccessToken(user, { sid: 'f1', amr: ['pwd'] }, { env: ENV });
    const claims = verifyAccessToken(token, { env: ENV });
    assert.equal(claims.sub, 'u1');
    assert.equal(claims.tv, 3);
    assert.equal(claims.sid, 'f1');
    const jwt = require('jsonwebtoken');
    const old = jwt.sign({ id: 'u1', role: 'admin' }, ENV.JWT_SECRET); // the pre-phase-2 format
    assert.equal(verifyAccessToken(old, { env: ENV }), null);
    const none = jwt.sign({ sub: 'u1', sid: 'f', tv: 0 }, '', { algorithm: 'none', issuer: 'd-auth', audience: 'axumia-api' });
    assert.equal(verifyAccessToken(none, { env: ENV }), null);
});

test('one default FRONTEND_URL; lists use the first origin for links', () => {
    const { DEFAULT_FRONTEND_URL, frontendUrl, frontendOrigins } = require('../config/frontendUrl');
    assert.equal(frontendUrl(undefined), DEFAULT_FRONTEND_URL);
    assert.equal(frontendUrl(''), DEFAULT_FRONTEND_URL);
    assert.equal(frontendUrl('https://a.example/, https://b.example'), 'https://a.example');
    assert.deepEqual(frontendOrigins('https://a.example/, https://b.example'), ['https://a.example', 'https://b.example']);
});
