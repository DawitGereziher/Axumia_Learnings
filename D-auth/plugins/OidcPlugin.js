const express = require('express');
const BasePlugin = require('./BasePlugin');
const { randomToken, sha256Hex } = require('../utils/crypto');
const cookies = require('../utils/cookies');
const { isValidAppVerifier } = require('../utils/oidc');

const STATE_TTL_MS = 10 * 60 * 1000;

function isPlaceholder(v) {
    return !v || String(v).includes('mock') || String(v).includes('change-me');
}

/**
 * Base for providers that speak OpenID Connect directly (Microsoft, Apple), without Passport.
 *
 *   GET  /<name>            sets a short-lived state cookie (state, nonce, PKCE verifier and, for the
 *                           mobile app, the hash of its verifier) and redirects to the provider
 *   GET|POST /<name>/callback  checks the state, exchanges the code, verifies the ID token and hands
 *                           the profile to AuthManager, which redirects to /oauth-success?code=...
 *
 * The mobile app starts with ?app_verifier=<random>: the one-time code is then bound to that verifier
 * instead of a browser cookie, and the app redeems it with POST /auth/oauth/exchange {code, verifier}.
 *
 * Subclasses implement: isConfigured(), authorizationUrl(), exchangeCode(), profileFromCallback(),
 * and may override callbackMethod ('get' | 'post') and stateCookieOptions().
 */
class OidcPlugin extends BasePlugin {
    get callbackMethod() { return 'get'; }

    /** True when the plugin has real credentials. */
    isConfigured() { return false; }

    /** True when sign-in with this provider works (real credentials, or the development mock). */
    isEnabled() { return this.isConfigured() || this._isMock(); }

    _isMock() {
        return process.env.ALLOW_MOCK_AUTH === 'true' && process.env.NODE_ENV !== 'production' && isPlaceholder(this.options.clientID);
    }

    // No Passport strategy: the routes below do the whole flow.
    registerStrategy() {}

    _cookieSettings(env) {
        const secure = cookies.cookieSecure(env);
        return { secure, sameSite: 'lax' };
    }

    _cookieName(secure) {
        return `${secure ? '__Secure-' : ''}axm_oidc_${this.name}`;
    }

    _readState(req, env) {
        const { secure } = this._cookieSettings(env);
        const raw = cookies.readCookie(req, this._cookieName(secure));
        if (!raw) return null;
        try {
            const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
            if (!parsed || typeof parsed.s !== 'string' || typeof parsed.n !== 'string') return null;
            if (typeof parsed.t !== 'number' || Date.now() - parsed.t > STATE_TTL_MS) return null;
            return parsed;
        } catch {
            return null;
        }
    }

    _clearState(req, res, env) {
        const { secure, sameSite } = this._cookieSettings(env);
        res.clearCookie(this._cookieName(secure), { path: `${req.baseUrl}/${this.name}/callback`, httpOnly: true, secure, sameSite });
    }

    _start(req, res, env) {
        const state = { s: randomToken(24), n: randomToken(24), v: randomToken(48), t: Date.now() };
        const appVerifier = req.query && req.query.app_verifier;
        if (appVerifier !== undefined) {
            if (!isValidAppVerifier(appVerifier)) return res.status(400).json({ error: 'app_verifier must be 43-128 URL-safe characters', code: 'VALIDATION' });
            state.a = sha256Hex(appVerifier);
        }
        const { secure, sameSite } = this._cookieSettings(env);
        res.cookie(this._cookieName(secure), Buffer.from(JSON.stringify(state)).toString('base64url'), {
            httpOnly: true,
            secure,
            sameSite,
            path: `${req.baseUrl}/${this.name}/callback`,
            maxAge: STATE_TTL_MS,
        });
        return res.redirect(this.authorizationUrl({ state: state.s, nonce: state.n, codeVerifier: state.v }));
    }

    async _callback(req, res, callbacks, env) {
        const params = this.callbackMethod === 'post' ? (req.body || {}) : (req.query || {});
        const saved = this._readState(req, env);
        this._clearState(req, res, env);
        const fail = (reason, detail) => {
            if (detail) console.warn(`[D-auth] ${this.name} sign-in failed: ${detail}`);
            return callbacks.onFailureRedirect(res, reason);
        };

        if (params.error) return fail('oauth_failed', `provider answered ${String(params.error).slice(0, 60)}`);
        if (!saved || typeof params.state !== 'string' || params.state !== saved.s) return fail('oauth_failed', 'state did not match');
        if (typeof params.code !== 'string' || !params.code) return fail('oauth_failed', 'no code');

        let profile;
        try {
            const claims = await this.exchangeCode({ code: params.code, nonce: saved.n, codeVerifier: saved.v });
            profile = this.profileFromCallback(claims, params);
        } catch (err) {
            return fail('oauth_failed', err.message);
        }
        return callbacks.onSuccess(profile, res, req, { appBindingHash: saved.a || null });
    }

    /** A fixed profile for local development with ALLOW_MOCK_AUTH=true. */
    mockProfile() { return null; }

    registerRoutes(router, passport, callbacks) {
        const env = callbacks.env || process.env;
        const name = this.name;
        const method = this.callbackMethod;
        const handle = (fn) => async (req, res) => {
            try {
                await fn(req, res);
            } catch (err) {
                console.error(`[D-auth] ${name} sign-in error:`, err.message);
                if (!res.headersSent) callbacks.onFailureRedirect(res, 'oauth_failed');
            }
        };

        if (this.isConfigured()) {
            router.get(`/${name}`, handle((req, res) => this._start(req, res, env)));
            const parsers = method === 'post' ? [express.urlencoded({ extended: false, limit: '20kb' })] : [];
            router[method](`/${name}/callback`, ...parsers, handle((req, res) => this._callback(req, res, callbacks, env)));
        } else if (this._isMock()) {
            router.get(`/${name}`, (req, res) => callbacks.onSuccess(this.mockProfile(), res, req));
            router.all(`/${name}/callback`, (req, res) => res.redirect('/'));
        } else {
            const label = name.charAt(0).toUpperCase() + name.slice(1);
            router.get(`/${name}`, (req, res) => res.status(400).json({ error: `${label} sign-in is not configured.` }));
            router.all(`/${name}/callback`, (req, res) => res.status(400).json({ error: `${label} sign-in is not configured.` }));
        }
    }
}

OidcPlugin.isPlaceholder = isPlaceholder;
module.exports = OidcPlugin;
