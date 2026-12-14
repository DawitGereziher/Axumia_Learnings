/**
 * Access tokens and short-lived MFA challenge tokens.
 *
 * Access token: HS256, 15 minutes, issuer "d-auth", audience "axumia-api".
 * Claims: sub/id, email, name, role, isEmailVerified, sid (session = refresh-token family),
 * tv (users.token_version at issue time), amr (RFC 8176: pwd, otp; "fed" for federated sign-in), jti.
 * Role and email-verified flags are informational: servers read the current values from the database.
 */
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const ISSUER = 'd-auth';
const AUDIENCE = 'axumia-api';
const MFA_AUDIENCE = 'd-auth:mfa';
const ALGORITHMS = ['HS256'];

function getSecret(env = process.env) {
    const secret = env.JWT_SECRET;
    if (!secret) {
        if (env.NODE_ENV === 'production') {
            throw new Error('FATAL: JWT_SECRET environment variable is required in production');
        }
        return 'dev-super-secret-change-in-production';
    }
    return secret;
}

function displayName(user) {
    return user.name ||
        [user.first_name, user.last_name].filter(Boolean).join(' ').trim() ||
        user.email || 'User';
}

/**
 * @param {object} user     row with id, email, role, is_email_verified, token_version
 * @param {object} session  { sid, amr }
 */
function generateAccessToken(user, session, options = {}) {
    if (!user || !session || !session.sid) throw new Error('generateAccessToken needs a user and a session');
    const payload = {
        id: user.id,
        email: user.email,
        name: displayName(user),
        role: user.role || 'student',
        isEmailVerified: Boolean(user.is_email_verified),
        sid: session.sid,
        tv: Number(user.token_version || 0),
        amr: Array.isArray(session.amr) ? session.amr : [],
    };
    return jwt.sign(payload, getSecret(options.env), {
        algorithm: 'HS256',
        expiresIn: options.accessTokenExpiry || (options.env || process.env).JWT_EXPIRES_IN || '15m',
        issuer: ISSUER,
        audience: AUDIENCE,
        subject: String(user.id),
        jwtid: crypto.randomUUID(),
    });
}

/** Verify an access token. Returns the claims, or null when invalid, expired or issued by the old format. */
function verifyAccessToken(token, options = {}) {
    if (typeof token !== 'string' || token.split('.').length !== 3) return null;
    try {
        const claims = jwt.verify(token, getSecret(options.env), {
            algorithms: ALGORITHMS, issuer: ISSUER, audience: AUDIENCE,
        });
        if (!claims || typeof claims !== 'object' || !claims.sub || !claims.sid || typeof claims.tv !== 'number') {
            return null;
        }
        return claims;
    } catch {
        return null;
    }
}

/** A 5-minute token proving the first factor passed; redeemed at POST /auth/mfa/verify. */
function generateMfaChallenge(user, { amr, delivery }, options = {}) {
    return jwt.sign({ amr, delivery }, getSecret(options.env), {
        algorithm: 'HS256', expiresIn: '5m', issuer: ISSUER, audience: MFA_AUDIENCE,
        subject: String(user.id), jwtid: crypto.randomUUID(),
    });
}

function verifyMfaChallenge(token, options = {}) {
    if (typeof token !== 'string') return null;
    try {
        return jwt.verify(token, getSecret(options.env), { algorithms: ALGORITHMS, issuer: ISSUER, audience: MFA_AUDIENCE });
    } catch {
        return null;
    }
}

// Backwards-compatible names used by older imports.
const verifyToken = verifyAccessToken;

module.exports = {
    generateAccessToken, verifyAccessToken, verifyToken,
    generateMfaChallenge, verifyMfaChallenge,
    ISSUER, AUDIENCE,
};
