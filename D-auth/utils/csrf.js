/**
 * Stateless HMAC CSRF tokens (OWASP CSRF Prevention Cheat Sheet, "HMAC based token pattern").
 * token = <random>.<HMAC-SHA256(key, sid + "." + random)>, bound to one session.
 * The API returns it in the JSON body of sign-in, refresh and /auth/me; the web app keeps it in memory
 * and sends it in the X-CSRF-Token header. A cross-site page can neither read it nor forge the signature.
 */
const crypto = require('crypto');
const { deriveKey, safeEqual } = require('./crypto');

const HEADER = 'x-csrf-token';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function sign(sid, nonce, env) {
    return crypto.createHmac('sha256', deriveKey('csrf', env)).update(`${sid}.${nonce}`).digest('base64url');
}

function issueCsrfToken(sid, env = process.env) {
    const nonce = crypto.randomBytes(16).toString('base64url');
    return `${nonce}.${sign(sid, nonce, env)}`;
}

function verifyCsrfToken(token, sid, env = process.env) {
    if (typeof token !== 'string' || !sid) return false;
    const [nonce, mac] = token.split('.');
    if (!nonce || !mac) return false;
    return safeEqual(mac, sign(sid, nonce, env));
}

function isSafeMethod(method) {
    return SAFE_METHODS.has(String(method || 'GET').toUpperCase());
}

module.exports = { issueCsrfToken, verifyCsrfToken, isSafeMethod, CSRF_HEADER: HEADER };
