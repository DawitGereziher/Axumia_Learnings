/**
 * checkJwt: stateless Express middleware for services that only hold the signing key.
 *
 * It checks the signature, issuer, audience, expiry and claims of a D-auth access token taken from
 * `Authorization: Bearer <token>` or the access cookie, and the CSRF header for cookie requests.
 * It does not see revocations (suspended accounts, signed-out sessions) until the token expires,
 * at most 15 minutes later. Inside the app that owns the database, use `dAuth.requireAuth` or the
 * API's global guard instead, which also check the session in the database on every request.
 */
const { authenticateRequestToken, AuthError } = require('../core/accessToken');

function checkJwt(req, res, next) {
    try {
        const result = authenticateRequestToken(req);
        if (!result) return res.status(401).json({ error: 'No token provided', code: 'NO_TOKEN' });
        const c = result.claims;
        req.user = {
            id: c.sub, sub: c.sub, email: c.email, name: c.name, role: c.role,
            isEmailVerified: Boolean(c.isEmailVerified), sid: c.sid, amr: c.amr || [],
            mfa: Array.isArray(c.amr) && c.amr.includes('otp'),
        };
        req.authSource = result.source;
        return next();
    } catch (err) {
        if (err instanceof AuthError) return res.status(err.status).json({ error: err.message, code: err.code });
        return next(err);
    }
}

module.exports = checkJwt;
