/**
 * The one place that reads an access token off a request. Used by D-auth's own routes and by the API's
 * global guard, so both apply the same rules:
 *   - `Authorization: Bearer <jwt>` wins when present; an invalid bearer token is an error,
 *     there is no silent fallback to the cookie;
 *   - otherwise the HttpOnly access cookie;
 *   - the legacy `x-auth-token` header is not accepted.
 */
const { verifyAccessToken } = require('../utils/jwt');
const { cookieNames, readCookie } = require('../utils/cookies');
const { verifyCsrfToken, isSafeMethod, CSRF_HEADER } = require('../utils/csrf');

class AuthError extends Error {
    constructor(status, code, message) {
        super(message);
        this.status = status;
        this.code = code;
    }
}

/** @returns {{ token: string, source: 'bearer' | 'cookie' } | null} */
function extractAccessToken(req, env = process.env) {
    const header = req.headers && req.headers.authorization;
    if (typeof header === 'string' && header.trim()) {
        const match = /^Bearer\s+(.+)$/i.exec(header.trim());
        if (!match) throw new AuthError(401, 'INVALID_TOKEN', 'Malformed Authorization header');
        return { token: match[1].trim(), source: 'bearer' };
    }
    const cookie = readCookie(req, cookieNames(env).access);
    if (cookie) return { token: cookie, source: 'cookie' };
    return null;
}

/**
 * Verify the token's signature and claims, and (for cookie sessions on state-changing requests)
 * the CSRF header. Database checks (user status, token version, session revocation) are done by the
 * caller, which owns the data access.
 * @returns {{ claims: object, source: 'bearer' | 'cookie' } | null}  null when no token was sent
 */
function authenticateRequestToken(req, { env = process.env, requireCsrf = true } = {}) {
    const extracted = extractAccessToken(req, env);
    if (!extracted) return null;
    const claims = verifyAccessToken(extracted.token, { env });
    if (!claims) throw new AuthError(401, 'INVALID_TOKEN', 'Invalid or expired token');
    if (extracted.source === 'cookie' && requireCsrf && !isSafeMethod(req.method)) {
        if (!verifyCsrfToken(req.headers && req.headers[CSRF_HEADER], claims.sid, env)) {
            throw new AuthError(403, 'CSRF_FAILED', 'Missing or invalid CSRF token');
        }
    }
    return { claims, source: extracted.source };
}

/**
 * Apply the database state to verified claims. `state` is
 * { id, email, first_name, last_name, role, is_email_verified, status, token_version, session_active }.
 * Returns the request user object.
 */
function resolveSessionUser(claims, state) {
    if (!state) throw new AuthError(401, 'INVALID_TOKEN', 'User no longer exists');
    if (state.status !== 'active') throw new AuthError(401, 'ACCOUNT_DISABLED', 'This account is not active');
    if (Number(state.token_version) !== Number(claims.tv)) {
        throw new AuthError(401, 'TOKEN_REVOKED', 'Session has been revoked; please sign in again');
    }
    if (!state.session_active) throw new AuthError(401, 'SESSION_REVOKED', 'Session has ended; please sign in again');
    const name = [state.first_name, state.last_name].filter(Boolean).join(' ').trim() || state.email;
    const amr = Array.isArray(claims.amr) ? claims.amr : [];
    return {
        id: state.id,
        sub: state.id,
        email: state.email,
        name,
        role: state.role,
        isEmailVerified: Boolean(state.is_email_verified),
        sid: claims.sid,
        amr,
        mfa: amr.includes('otp'),
    };
}

module.exports = { AuthError, extractAccessToken, authenticateRequestToken, resolveSessionUser };
