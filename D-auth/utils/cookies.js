/**
 * Cookie names, attributes and a small parser (no cookie-parser dependency).
 *
 * Production uses the __Host- / __Secure- prefixes, which browsers only accept over HTTPS with the
 * matching attributes, so a sub-domain or a plain-HTTP response cannot overwrite them.
 */
const ACCESS_MAX_AGE_MS = 15 * 60 * 1000;

function cookieSecure(env = process.env) {
    if (env.COOKIE_SECURE === 'true') return true;
    if (env.COOKIE_SECURE === 'false') return false;
    return env.NODE_ENV === 'production';
}

function cookieNames(env = process.env) {
    const secure = cookieSecure(env);
    return {
        access: secure ? '__Host-axm_at' : 'axm_at',
        refresh: secure ? '__Secure-axm_rt' : 'axm_rt',
        oauthBinding: secure ? '__Secure-axm_ob' : 'axm_ob',
    };
}

/** Paths the refresh cookie is sent to: only the D-auth routes that need it. */
const REFRESH_PATH = '/auth';

function parseCookies(header) {
    const out = {};
    if (typeof header !== 'string' || !header) return out;
    for (const part of header.split(';')) {
        const idx = part.indexOf('=');
        if (idx < 0) continue;
        const name = part.slice(0, idx).trim();
        if (!name || Object.prototype.hasOwnProperty.call(out, name)) continue;
        let value = part.slice(idx + 1).trim();
        if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
        try { out[name] = decodeURIComponent(value); } catch { out[name] = value; }
    }
    return out;
}

function readCookie(req, name) {
    if (req.cookies && typeof req.cookies[name] === 'string') return req.cookies[name];
    return parseCookies(req.headers && req.headers.cookie)[name];
}

function baseOptions(env) {
    return { secure: cookieSecure(env), path: '/' };
}

function setAccessCookie(res, accessToken, env = process.env) {
    const names = cookieNames(env);
    res.cookie(names.access, accessToken, { ...baseOptions(env), httpOnly: true, sameSite: 'lax', maxAge: ACCESS_MAX_AGE_MS });
}

/**
 * Set the session cookies on an Express response. The access cookie is Lax (sent with same-site requests);
 * the refresh cookie is Strict and scoped to /auth, so no other site can make the browser present it.
 */
function setSessionCookies(res, { accessToken, refreshToken, refreshExpiresAt }, env = process.env) {
    const names = cookieNames(env);
    setAccessCookie(res, accessToken, env);
    res.cookie(names.refresh, refreshToken, {
        ...baseOptions(env), path: REFRESH_PATH, httpOnly: true, sameSite: 'strict', expires: refreshExpiresAt,
    });
}

function clearSessionCookies(res, env = process.env) {
    const names = cookieNames(env);
    const base = baseOptions(env);
    res.clearCookie(names.access, { ...base, httpOnly: true, sameSite: 'lax' });
    res.clearCookie(names.refresh, { ...base, path: REFRESH_PATH, httpOnly: true, sameSite: 'strict' });
}

module.exports = {
    cookieNames, cookieSecure, parseCookies, readCookie, setAccessCookie, setSessionCookies, clearSessionCookies,
    REFRESH_PATH, ACCESS_MAX_AGE_MS,
};
