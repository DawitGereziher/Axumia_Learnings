/**
 * Small OpenID Connect helpers for the Microsoft and Apple plugins: a JWKS cache, ID token
 * verification and the token-endpoint request. No extra dependencies: jsonwebtoken verifies the
 * signature with a public key built from the provider's JWK (node:crypto).
 */
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const DEFAULT_TIMEOUT_MS = 10 * 1000;

function fetchFn(fetchImpl) {
    const f = fetchImpl || globalThis.fetch;
    if (typeof f !== 'function') throw new Error('D-auth needs fetch (Node 18 or later)');
    return f;
}

function timeoutSignal(ms) {
    return typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined;
}

/**
 * The provider's signing keys, fetched on first use and kept for `ttlMs`. A token signed with a key
 * that is not in the cache triggers one refetch (providers rotate keys), at most every `minRefetchMs`.
 */
function createJwksCache(url, { fetchImpl, ttlMs = 60 * 60 * 1000, minRefetchMs = 30 * 1000, now = Date.now } = {}) {
    let keys = null; // Map kid -> KeyObject
    let fetchedAt = 0;
    let inFlight = null;

    async function load() {
        if (!inFlight) {
            inFlight = (async () => {
                const res = await fetchFn(fetchImpl)(url, { headers: { Accept: 'application/json' }, signal: timeoutSignal(DEFAULT_TIMEOUT_MS) });
                if (!res.ok) throw new Error(`JWKS request failed with ${res.status}`);
                const body = await res.json();
                const next = new Map();
                for (const jwk of (body && Array.isArray(body.keys) ? body.keys : [])) {
                    if (!jwk || !jwk.kid || (jwk.use && jwk.use !== 'sig')) continue;
                    try {
                        next.set(jwk.kid, crypto.createPublicKey({ key: jwk, format: 'jwk' }));
                    } catch {
                        // skip keys node cannot read
                    }
                }
                keys = next;
                fetchedAt = now();
            })().finally(() => { inFlight = null; });
        }
        return inFlight;
    }

    return {
        async getKey(kid) {
            if (!keys || now() - fetchedAt > ttlMs) await load();
            if (!keys.has(kid) && now() - fetchedAt > minRefetchMs) await load();
            const key = keys.get(kid);
            if (!key) throw new Error('ID token signed with an unknown key');
            return key;
        },
    };
}

/**
 * Verifies an ID token's signature, expiry, audience and nonce, and its issuer: a string, or a
 * function given the claims that returns true when the issuer is acceptable (Microsoft's
 * multi-tenant endpoint issues tokens per tenant).
 */
async function verifyIdToken(idToken, { jwks, audience, issuer, nonce, algorithms = ['RS256'], clockToleranceSec = 60 }) {
    if (typeof idToken !== 'string' || !idToken) throw new Error('No ID token');
    const decoded = jwt.decode(idToken, { complete: true });
    if (!decoded || !decoded.header || !decoded.header.kid) throw new Error('ID token has no key id');
    if (!algorithms.includes(decoded.header.alg)) throw new Error('ID token uses an unexpected algorithm');
    const key = await jwks.getKey(decoded.header.kid);
    const claims = jwt.verify(idToken, key, {
        algorithms,
        audience,
        ...(typeof issuer === 'string' ? { issuer } : {}),
        clockTolerance: clockToleranceSec,
    });
    if (typeof issuer === 'function' && !issuer(claims)) throw new Error('ID token has an unexpected issuer');
    if (nonce !== undefined && claims.nonce !== nonce) throw new Error('ID token nonce does not match');
    if (!claims.sub) throw new Error('ID token has no subject');
    return claims;
}

/** POSTs a form to a token endpoint and returns the JSON answer; provider errors become exceptions. */
async function postForm(url, params, { fetchImpl } = {}) {
    const res = await fetchFn(fetchImpl)(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams(params).toString(),
        signal: timeoutSignal(DEFAULT_TIMEOUT_MS),
    });
    let body = null;
    try { body = await res.json(); } catch { body = null; }
    if (!res.ok || !body) {
        const reason = body && (body.error_description || body.error);
        throw new Error(`Token request failed with ${res.status}${reason ? `: ${String(reason).slice(0, 200)}` : ''}`);
    }
    return body;
}

/** PKCE S256 challenge for a verifier (RFC 7636). */
function pkceChallenge(verifier) {
    return crypto.createHash('sha256').update(verifier).digest('base64url');
}

/** A verifier the mobile app sends to bind the sign-in to itself: 43-128 URL-safe characters. */
function isValidAppVerifier(value) {
    return typeof value === 'string' && /^[A-Za-z0-9_-]{43,128}$/.test(value);
}

module.exports = { createJwksCache, verifyIdToken, postForm, pkceChallenge, isValidAppVerifier };
