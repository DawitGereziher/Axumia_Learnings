const crypto = require('crypto');
const express = require('express');
const passport = require('passport');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcrypt');

const { generateAccessToken, generateMfaChallenge, verifyMfaChallenge } = require('../utils/jwt');
const { generateRefreshToken, hashRefreshToken } = require('../utils/refreshToken');
const { sha256Hex, randomToken, deriveKey, encrypt, decrypt } = require('../utils/crypto');
const { generateSecret, verifyTotp, otpauthUri, base32Encode } = require('../utils/totp');
const { validateNewPassword, normalizePassword } = require('../utils/passwordPolicy');
const { issueCsrfToken } = require('../utils/csrf');
const cookies = require('../utils/cookies');
const emailService = require('../utils/email');
const { createRateLimitBypass } = require('../utils/rateLimitBypass');
const { classifyBirthDate, legalVersions } = require('../utils/age');
const { AuthError, authenticateRequestToken, resolveSessionUser } = require('./accessToken');
const { frontendOrigins, frontendUrl } = require('../config/frontendUrl');
const { MemoryOAuthCodeStore } = require('./oauthCodeStore');

const DAY = 24 * 60 * 60 * 1000;
const DEFAULTS = {
    refreshIdleMs: 30 * DAY, // a refresh token expires after 30 days without use
    sessionAbsoluteMs: 90 * DAY, // a session ends 90 days after sign-in, whatever happens (ASVS 7.3.2)
    refreshGraceMs: 10 * 1000, // two tabs refreshing at once are not treated as theft
    lockThreshold: 10, // consecutive failures before a temporary lock (NIST SP 800-63B 3.2.2)
    lockMs: 15 * 60 * 1000,
    oauthCodeTtlMs: 60 * 1000,
    recoveryCodeCount: 10,
};

// ─── Rate limiters ────────────────────────────────────────────────────────────
function buildLimiters(env) {
    const skip = createRateLimitBypass(env);
    const common = { standardHeaders: true, legacyHeaders: false, skip };
    return {
        auth: rateLimit({ ...common, windowMs: 15 * 60 * 1000, max: 20, message: { error: 'Too many requests. Please try again later.', code: 'RATE_LIMITED' } }),
        strict: rateLimit({ ...common, windowMs: 60 * 60 * 1000, max: 5, message: { error: 'Too many attempts. Please try again in 1 hour.', code: 'RATE_LIMITED' } }),
    };
}

// A hash to compare against when the email is unknown, so response time does not reveal which emails exist.
let dummyHashPromise = null;
async function dummyPasswordCheck(password) {
    if (!dummyHashPromise) dummyHashPromise = bcrypt.hash(randomToken(16), 12);
    await bcrypt.compare(String(password || '').slice(0, 72), await dummyHashPromise);
    return false;
}

function safeUser(u) {
    return {
        id: u.id,
        email: u.email,
        first_name: u.first_name,
        last_name: u.last_name,
        role: u.role,
        image: u.image || null,
        is_email_verified: u.is_email_verified,
    };
}

function normalizeRecoveryCode(code) {
    return String(code || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function newRecoveryCode() {
    const raw = base32Encode(crypto.randomBytes(5)).toLowerCase(); // 40 bits, 8 characters
    return `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

function sendError(res, status, code, error) {
    return res.status(status).json({ error, code });
}

function weakPassword(res, problems) {
    return res.status(400).json({ error: problems[0], code: 'WEAK_PASSWORD', problems });
}

// ─── AuthManager ──────────────────────────────────────────────────────────────
class AuthManager {
    /**
     * @param {object} options
     * @param {import('./BaseAdapter')} options.adapter
     * @param {Array}  [options.plugins]     OAuth plugins
     * @param {string} [options.appName]     used in email subjects and the authenticator label
     * @param {object} [options.cors]        cors() options; string origins are also the allow-list for cookie requests
     * @param {object} [options.jwt]         { accessTokenExpiry }
     * @param {object} [options.codeStore]   OAuth hand-off store ({ put, take }); use Redis with more than one replica
     * @param {object} [options.session]     overrides for DEFAULTS
     * @param {Function} [options.fetchImpl] fetch used by the breached-password check (tests)
     * @param {object} [options.env]         environment (defaults to process.env)
     * @param {Function} [options.onRegistered] called with ({ id, email, first_name, role }, { method }) after a new
     *                                          account is created (e.g. to queue a welcome email); errors are logged only
     */
    constructor(options = {}) {
        this.adapter = options.adapter || null;
        if (!this.adapter) throw new Error('D-auth needs a storage adapter');
        this.plugins = options.plugins || [];
        this.appName = options.appName || 'App';
        this.jwtOptions = options.jwt || {};
        this.env = options.env || process.env;
        this.settings = { ...DEFAULTS, ...(options.session || {}) };
        this.codeStore = options.codeStore || new MemoryOAuthCodeStore();
        this.fetchImpl = options.fetchImpl;
        this.onFailure = options.onFailure || null;
        this.onRegistered = typeof options.onRegistered === 'function' ? options.onRegistered : null;
        this.email = options.emailService || emailService;

        if (!options.codeStore && this.env.NODE_ENV === 'production') {
            console.warn('[D-auth] In-memory OAuth code store in production: social sign-in will not work across replicas.');
        }

        this.router = express.Router();
        this.passport = passport;
        this.limiters = buildLimiters(this.env);

        const corsOpts = options.cors || { origin: frontendOrigins(this.env.FRONTEND_URL), credentials: true };
        this.allowedOrigins = [].concat(corsOpts.origin || []).filter((o) => typeof o === 'string');

        this.router.use(helmet({ crossOriginResourcePolicy: false }));
        this.router.use(cors(corsOpts));
        this.router.use(express.json({ limit: '20kb' }));
        this.router.use(this.passport.initialize());

        Promise.resolve(this.adapter.init ? this.adapter.init() : null)
            .catch((err) => console.error('[D-auth] Adapter init failed:', err.message));

        this.requireAuth = this._requireAuth.bind(this);
        this._registerRoutes();
    }

    // ── Request helpers ───────────────────────────────────────────────────────

    _meta(req) {
        const ua = req.headers['user-agent'];
        return {
            ip: req.ip || null,
            userAgent: ua ? String(ua).slice(0, 512) : null,
            requestId: req.headers['x-request-id'] ? String(req.headers['x-request-id']).slice(0, 128) : null,
        };
    }

    _wantsCookies(req) {
        return String(req.headers['x-auth-delivery'] || '').toLowerCase() === 'cookie';
    }

    /** Cookie-authenticated D-auth calls must come from an allowed origin. Browsers send Origin on every POST. */
    _originAllowed(req) {
        const origin = req.headers.origin;
        if (!origin || this.allowedOrigins.length === 0) return true;
        return this.allowedOrigins.includes(origin);
    }

    /** Tells the host app about a new account. Never fails the registration. */
    async _notifyRegistered(user, method) {
        if (!this.onRegistered || !user) return;
        try {
            await this.onRegistered(
                { id: user.id, email: user.email, first_name: user.first_name || null, role: user.role },
                { method },
            );
        } catch (e) {
            console.warn('[D-auth] onRegistered hook failed (non-fatal):', e.message);
        }
    }

    async _audit(req, event) {
        try {
            await this.adapter.recordAuditEvent({ ...this._meta(req), ...event });
        } catch (err) {
            console.error('[D-auth] Failed to write audit event', event.action, err.message);
        }
    }

    async _requireAuth(req, res, next) {
        try {
            const result = authenticateRequestToken(req, { env: this.env });
            if (!result) return sendError(res, 401, 'NO_TOKEN', 'No token provided');
            const state = await this.adapter.getSessionState(result.claims.sub, result.claims.sid);
            req.user = resolveSessionUser(result.claims, state);
            req.authSource = result.source;
            return next();
        } catch (err) {
            if (err instanceof AuthError) return sendError(res, err.status, err.code, err.message);
            return next(err);
        }
    }

    _mfaKey() {
        return deriveKey('mfa-totp', this.env);
    }

    _delivery(req) {
        return req.authSource === 'cookie' ? 'cookie' : 'body';
    }

    // ── Session issuance ──────────────────────────────────────────────────────

    /** Start a new session (refresh-token family) and deliver it as cookies or JSON. */
    async _startSession(req, res, user, amr, delivery) {
        const familyId = crypto.randomUUID();
        const refreshToken = generateRefreshToken();
        const now = Date.now();
        const sessionExpiresAt = new Date(now + this.settings.sessionAbsoluteMs);
        const expiresAt = new Date(Math.min(now + this.settings.refreshIdleMs, sessionExpiresAt.getTime()));
        await this.adapter.createRefreshToken({
            userId: user.id,
            familyId,
            parentId: null,
            tokenHash: hashRefreshToken(refreshToken),
            expiresAt,
            sessionExpiresAt,
            amr,
            ...this._meta(req),
        });
        await this.adapter.recordLoginSuccess(user.id);
        return this._deliver(res, user, { sid: familyId, amr }, refreshToken, expiresAt, delivery);
    }

    _deliver(res, user, session, refreshToken, refreshExpiresAt, delivery) {
        const accessToken = generateAccessToken(user, session, { ...this.jwtOptions, env: this.env });
        if (delivery === 'cookie') {
            cookies.setSessionCookies(res, { accessToken, refreshToken, refreshExpiresAt }, this.env);
            return { user: safeUser(user), csrfToken: issueCsrfToken(session.sid, this.env), amr: session.amr };
        }
        return { accessToken, refreshToken, user: safeUser(user), amr: session.amr };
    }

    /** New access token for the current session after its amr changed, delivered the way the request came in. */
    async _reissueAccess(req, res, userId, sid, amr) {
        const user = await this.adapter.getUserById(userId);
        const accessToken = generateAccessToken(user, { sid, amr }, { ...this.jwtOptions, env: this.env });
        if (req.authSource === 'cookie') {
            cookies.setAccessCookie(res, accessToken, this.env);
            return {};
        }
        return { accessToken };
    }

    async _mfaChallengeOrSession(req, res, user, amr, delivery) {
        const factor = await this.adapter.getMfaFactor(user.id);
        if (factor && factor.confirmed_at) {
            return { mfaRequired: true, mfaToken: generateMfaChallenge(user, { amr, delivery }, { env: this.env }) };
        }
        return this._startSession(req, res, user, amr, delivery);
    }

    async _verifySecondFactor(userId, { code, recoveryCode }) {
        const factor = await this.adapter.getMfaFactor(userId);
        if (!factor || !factor.confirmed_at) return null;
        if (code) {
            const step = verifyTotp(decrypt(factor.secret_enc, this._mfaKey()), code);
            if (step !== null && (await this.adapter.useMfaStep(userId, step))) return 'totp';
            return null;
        }
        if (recoveryCode) {
            const ok = await this.adapter.consumeRecoveryCode(userId, sha256Hex(normalizeRecoveryCode(recoveryCode)));
            return ok ? 'recovery_code' : null;
        }
        return null;
    }

    async _newRecoveryCodes(userId) {
        const codes = Array.from({ length: this.settings.recoveryCodeCount }, newRecoveryCode);
        await this.adapter.replaceRecoveryCodes(userId, codes.map((c) => sha256Hex(normalizeRecoveryCode(c))));
        return codes;
    }

    _isLocked(user) {
        return Boolean(user.locked_until && new Date(user.locked_until).getTime() > Date.now());
    }

    async _checkPassword(user, password) {
        if (!user.password_hash || typeof password !== 'string') return false;
        const normalized = normalizePassword(password);
        if (await this.adapter.verifyPassword(user, normalized)) return true;
        // Accounts created before passwords were normalised may hold a hash of the raw input.
        return normalized !== password && this.adapter.verifyPassword(user, password);
    }

    async _countFailure(req, user, action) {
        const { lockedUntil } = await this.adapter.recordLoginFailure(user.id, {
            threshold: this.settings.lockThreshold,
            lockMs: this.settings.lockMs,
        });
        await this._audit(req, { actorId: user.id, action, targetType: 'user', targetId: user.id, outcome: 'failure' });
        if (lockedUntil && new Date(lockedUntil).getTime() > Date.now()) {
            await this._audit(req, {
                actorId: user.id, action: 'auth.account_locked', targetType: 'user', targetId: user.id,
                metadata: { lockedUntil: new Date(lockedUntil).toISOString() },
            });
        }
    }

    // ── OAuth ─────────────────────────────────────────────────────────────────

    _oauthFailureRedirect(res, reason) {
        const base = frontendUrl(this.env.FRONTEND_URL);
        return res.redirect(`${base}/login?error=${encodeURIComponent(reason)}`);
    }

    /**
     * @param {object} [opts]
     * @param {string|null} [opts.appBindingHash] SHA-256 (hex) of the mobile app's verifier: the code is then
     *        redeemed with that verifier (POST /oauth/exchange {code, verifier}) instead of the browser cookie.
     */
    async _handleOAuthSuccess(rawProfile, plugin, res, req, opts = {}) {
        const base = frontendUrl(this.env.FRONTEND_URL);
        const fail = (reason) => this._oauthFailureRedirect(res, reason);
        try {
            const email = (rawProfile && rawProfile.emails && rawProfile.emails[0] && rawProfile.emails[0].value) || null;
            const provider = (rawProfile && rawProfile.provider) || plugin.name;
            const providerId = rawProfile && (rawProfile.id || rawProfile.sub);
            if (!providerId) return fail('oauth_failed');

            let userId = await this.adapter.getUserByProvider(provider, providerId);
            let user = null;
            if (!userId) {
                // A first sign-in needs an address; later ones are found by the provider's account id.
                if (!email) return fail('oauth_no_email');
                const json = rawProfile._json || {};
                const providerVerified = !(json.email_verified === false || json.verified_email === false);
                user = await this.adapter.getUserByEmail(email);
                if (user) {
                    // Link to an existing account only when the provider vouches for the address.
                    if (!providerVerified) return fail('oauth_email_unverified');
                } else {
                    const names = rawProfile.name || {};
                    user = await this.adapter.createUser({
                        email,
                        first_name: names.givenName || (rawProfile.displayName || '').split(' ')[0] || '',
                        last_name: names.familyName || (rawProfile.displayName || '').split(' ').slice(1).join(' ') || '',
                        image: (rawProfile.photos && rawProfile.photos[0] && rawProfile.photos[0].value) || null,
                        role: 'student',
                        // An address the provider does not vouch for still has to be confirmed by email.
                        is_email_verified: providerVerified,
                    });
                    await this._audit(req, { actorId: user.id, actorRole: user.role, action: 'auth.registered', targetType: 'user', targetId: user.id, metadata: { method: provider } });
                    void this._notifyRegistered(user, provider);
                }
                userId = user.id;
                await this.adapter.linkAccount(userId, provider, providerId);
            }
            if (!user) user = await this.adapter.getUserById(userId);
            if (!user || user.status !== 'active') return fail('account_disabled');

            const code = randomToken(32);
            if (opts.appBindingHash) {
                // Mobile app (web view): no browser cookie; the app proves it started the sign-in with its verifier.
                // The web view stops at this API page, so the website never sees (or spends) the code.
                await this.codeStore.put(code, { userId, provider, bindingHash: opts.appBindingHash, mode: 'app' }, this.settings.oauthCodeTtlMs);
                return res.redirect(`${req.baseUrl || ''}/oauth/app-complete?code=${encodeURIComponent(code)}`);
            }
            const binding = randomToken(32);
            await this.codeStore.put(code, { userId, provider, bindingHash: sha256Hex(binding) }, this.settings.oauthCodeTtlMs);

            // The code only works together with this cookie, so only in the browser that finished the provider flow.
            res.cookie(cookies.cookieNames(this.env).oauthBinding, binding, {
                httpOnly: true,
                secure: cookies.cookieSecure(this.env),
                sameSite: 'lax',
                path: '/auth/oauth',
                maxAge: this.settings.oauthCodeTtlMs,
            });
            return res.redirect(`${base}/oauth-success?code=${encodeURIComponent(code)}`);
        } catch (err) {
            console.error('[D-auth] OAuth sign-in error:', err.message);
            return fail('oauth_failed');
        }
    }

    /**
     * Starts a session for a user that another part of the application has already authenticated,
     * such as a verified LTI 1.3 launch. The caller is responsible for that proof. A second factor
     * the user turned on is still required: the result is then an MFA challenge, as after a password.
     *
     * @param {object} req       incoming request (for audit metadata)
     * @param {object} res       response (cookie delivery sets cookies on it)
     * @param {string} userId
     * @param {object} opts
     * @param {string[]} opts.amr        authentication methods, e.g. ['lti']
     * @param {'cookie'|'body'} [opts.delivery='body']
     * @param {string} opts.method       recorded in the audit log, e.g. 'lti'
     */
    async issueExternalSession(req, res, userId, { amr, delivery = 'body', method }) {
        const user = await this.adapter.getUserById(userId);
        if (!user || user.status !== 'active') {
            const err = new Error('This account is not active.');
            err.status = 403;
            err.code = 'ACCOUNT_DISABLED';
            throw err;
        }
        const body = await this._mfaChallengeOrSession(req, res, user, amr, delivery);
        if (!body.mfaRequired) {
            await this._audit(req, { actorId: user.id, actorRole: user.role, action: 'auth.login_succeeded', targetType: 'user', targetId: user.id, metadata: { method } });
        }
        return body;
    }

    // ── Routes ────────────────────────────────────────────────────────────────
    _registerRoutes() {
        const r = this.router;
        const auth = this.requireAuth;
        const { auth: authLimiter, strict: strictLimiter } = this.limiters;
        const handle = (name, fn) => async (req, res, next) => {
            try {
                await fn(req, res, next);
            } catch (err) {
                console.error(`[D-auth] ${name} error:`, err);
                if (!res.headersSent) sendError(res, 500, 'SERVER_ERROR', 'Server error');
            }
        };

        r.get('/health', (req, res) => res.json({ status: 'ok', module: 'd-auth', timestamp: new Date().toISOString() }));

        // ── Registration and sign-in ──────────────────────────────────────────

        r.post('/register', authLimiter, handle('Register', async (req, res) => {
            const { email, password, first_name, last_name, role, birth_date, accept_terms, marketing_opt_in } = req.body || {};
            if (typeof email !== 'string' || typeof password !== 'string') return sendError(res, 400, 'VALIDATION', 'email and password are required');
            if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return sendError(res, 400, 'VALIDATION', 'A valid email is required');

            // Age and terms (phase 7). Apps from before phase 7 send neither; those accounts are
            // asked on first use (GET /api/privacy/status) before they can pay, book or post.
            let ageStatus = 'unknown';
            let birthDate = null;
            if (birth_date !== undefined && birth_date !== null && birth_date !== '') {
                const age = classifyBirthDate(birth_date, this.env);
                if (age.error) return sendError(res, 400, 'VALIDATION', age.error);
                if (age.band === 'too_young') {
                    return sendError(res, 403, 'TOO_YOUNG', `You need to be at least ${age.minAge} to create an account. A parent or guardian can create one for you.`);
                }
                ageStatus = age.band === 'adult' ? 'adult' : 'minor_pending';
                birthDate = age.iso;
            }
            if (accept_terms !== undefined && accept_terms !== true) {
                return sendError(res, 400, 'TERMS_REQUIRED', 'Please accept the terms of service and privacy notice');
            }
            if (birthDate && accept_terms !== true) {
                return sendError(res, 400, 'TERMS_REQUIRED', 'Please accept the terms of service and privacy notice');
            }

            const problems = await validateNewPassword(password, { email, first_name, last_name }, { env: this.env, fetchImpl: this.fetchImpl });
            if (problems.length) return weakPassword(res, problems);
            if (await this.adapter.getUserByEmail(email)) return sendError(res, 409, 'EMAIL_TAKEN', 'Email already registered');

            const userRole = ['student', 'instructor'].includes(role) ? role : 'student';
            const user = await this.adapter.createUser({
                email, password: normalizePassword(password), first_name, last_name, role: userRole,
                birth_date: birthDate, age_status: ageStatus,
            });

            const consents = [];
            if (accept_terms === true) {
                const versions = legalVersions(this.env);
                consents.push({ purpose: 'terms', granted: true, version: versions.terms });
                consents.push({ purpose: 'privacy', granted: true, version: versions.privacy });
            }
            if (typeof marketing_opt_in === 'boolean') consents.push({ purpose: 'marketing_email', granted: marketing_opt_in });
            try {
                const ua = req.headers['user-agent'];
                await this.adapter.recordConsents(user.id, consents, {
                    source: 'signup', ip: req.ip || null, userAgent: ua ? String(ua).slice(0, 512) : null,
                });
            } catch (e) {
                // The account still works; the app asks again before anything that needs consent.
                console.warn('[D-auth] Could not record consent (non-fatal):', e.message);
            }

            try {
                const code = await this.adapter.createEmailVerification(user.id);
                await this.email.sendVerificationEmail(user.email, { name: first_name || user.email, code, appName: this.appName });
            } catch (e) {
                console.warn('[D-auth] Verification email failed (non-fatal):', e.message);
            }

            await this._audit(req, { actorId: user.id, actorRole: user.role, action: 'auth.registered', targetType: 'user', targetId: user.id, metadata: { method: 'password' } });
            void this._notifyRegistered(user, 'password');
            const body = await this._startSession(req, res, user, ['pwd'], this._wantsCookies(req) ? 'cookie' : 'body');
            return res.status(201).json({
                message: 'Registration successful. Please verify your email.',
                ...body,
                privacy: { age_status: ageStatus, needs_guardian: ageStatus === 'minor_pending' },
            });
        }));

        r.post('/login', authLimiter, handle('Login', async (req, res) => {
            const { email, password } = req.body || {};
            if (typeof email !== 'string' || typeof password !== 'string') return sendError(res, 400, 'VALIDATION', 'email and password are required');

            const user = await this.adapter.getUserByEmail(email);
            if (!user) {
                await dummyPasswordCheck(password);
                await this._audit(req, { action: 'auth.login_failed', outcome: 'failure', metadata: { reason: 'unknown_email' } });
                return sendError(res, 401, 'INVALID_CREDENTIALS', 'Invalid credentials');
            }
            if (this._isLocked(user)) {
                await this._audit(req, { actorId: user.id, action: 'auth.login_blocked', targetType: 'user', targetId: user.id, outcome: 'failure', metadata: { reason: 'locked' } });
                return sendError(res, 429, 'ACCOUNT_LOCKED', 'Too many failed sign-in attempts. Please try again later or reset your password.');
            }
            if (!(await this._checkPassword(user, password))) {
                await this._countFailure(req, user, 'auth.login_failed');
                return sendError(res, 401, 'INVALID_CREDENTIALS', 'Invalid credentials');
            }
            if (user.status !== 'active') {
                await this._audit(req, { actorId: user.id, action: 'auth.login_blocked', targetType: 'user', targetId: user.id, outcome: 'failure', metadata: { reason: user.status } });
                return sendError(res, 403, 'ACCOUNT_DISABLED', 'This account is not active. Please contact support.');
            }

            const body = await this._mfaChallengeOrSession(req, res, user, ['pwd'], this._wantsCookies(req) ? 'cookie' : 'body');
            if (!body.mfaRequired) {
                await this._audit(req, { actorId: user.id, actorRole: user.role, action: 'auth.login_succeeded', targetType: 'user', targetId: user.id, metadata: { method: 'password' } });
            }
            return res.json(body);
        }));

        r.post('/mfa/verify', authLimiter, handle('MFA verify', async (req, res) => {
            const { mfaToken, code, recoveryCode } = req.body || {};
            const challenge = verifyMfaChallenge(mfaToken, { env: this.env });
            if (!challenge) return sendError(res, 401, 'MFA_CHALLENGE_INVALID', 'The sign-in attempt expired. Please sign in again.');

            const user = await this.adapter.getUserById(challenge.sub);
            if (!user || user.status !== 'active') return sendError(res, 403, 'ACCOUNT_DISABLED', 'This account is not active.');
            if (this._isLocked(user)) return sendError(res, 429, 'ACCOUNT_LOCKED', 'Too many failed attempts. Please try again later.');

            const method = await this._verifySecondFactor(user.id, { code, recoveryCode });
            if (!method) {
                await this._countFailure(req, user, 'auth.mfa_failed');
                return sendError(res, 401, 'MFA_INVALID', 'That code is not valid. Please try again.');
            }
            if (method === 'recovery_code') {
                await this._audit(req, { actorId: user.id, action: 'auth.mfa_recovery_code_used', targetType: 'user', targetId: user.id });
            }
            const amr = [...new Set([...(challenge.amr || []), 'otp', 'mfa'])];
            const body = await this._startSession(req, res, user, amr, challenge.delivery === 'cookie' ? 'cookie' : 'body');
            await this._audit(req, { actorId: user.id, actorRole: user.role, action: 'auth.login_succeeded', targetType: 'user', targetId: user.id, metadata: { method: (challenge.amr || []).join('+'), mfa: method } });
            if (method === 'recovery_code') body.recoveryCodesRemaining = await this.adapter.countRecoveryCodes(user.id);
            return res.json(body);
        }));

        // ── Session maintenance ───────────────────────────────────────────────

        r.post('/refresh', authLimiter, handle('Refresh', async (req, res) => {
            const fromBody = req.body && typeof req.body.refreshToken === 'string' ? req.body.refreshToken : null;
            const fromCookie = cookies.readCookie(req, cookies.cookieNames(this.env).refresh);
            const token = fromBody || fromCookie;
            const viaCookie = !fromBody && Boolean(fromCookie);
            if (!token) return sendError(res, 401, 'NO_REFRESH_TOKEN', 'No refresh token provided');
            if (viaCookie && !this._originAllowed(req)) return sendError(res, 403, 'ORIGIN_REJECTED', 'Origin not allowed');

            const childToken = generateRefreshToken();
            const result = await this.adapter.rotateRefreshToken(hashRefreshToken(token), {
                tokenHash: hashRefreshToken(childToken),
                expiresAt: new Date(Date.now() + this.settings.refreshIdleMs),
                ...this._meta(req),
            }, { graceMs: this.settings.refreshGraceMs });

            if (result.status === 'superseded') {
                // Another tab refreshed a moment ago; its cookies are already in the browser. Keep them.
                return sendError(res, 401, 'REFRESH_SUPERSEDED', 'Session was refreshed by another request; retry');
            }
            if (result.status === 'reuse') {
                await this._audit(req, { actorId: result.userId, action: 'auth.refresh_reuse_detected', targetType: 'session', targetId: result.familyId, outcome: 'failure' });
            }
            if (result.status !== 'rotated') {
                if (viaCookie) cookies.clearSessionCookies(res, this.env);
                return sendError(res, 401, result.status === 'reuse' ? 'REFRESH_REUSED' : 'REFRESH_INVALID', 'Session expired; please sign in again');
            }

            const user = await this.adapter.getUserById(result.userId);
            if (!user || user.status !== 'active') {
                await this.adapter.revokeFamily(result.familyId, 'account_disabled');
                if (viaCookie) cookies.clearSessionCookies(res, this.env);
                return sendError(res, 401, 'ACCOUNT_DISABLED', 'This account is not active.');
            }
            return res.json(this._deliver(res, user, { sid: result.familyId, amr: result.amr || [] }, childToken, result.expiresAt, viaCookie ? 'cookie' : 'body'));
        }));

        r.post('/logout', handle('Logout', async (req, res) => {
            const fromBody = req.body && typeof req.body.refreshToken === 'string' ? req.body.refreshToken : null;
            const fromCookie = cookies.readCookie(req, cookies.cookieNames(this.env).refresh);
            if (!fromBody && fromCookie && !this._originAllowed(req)) return sendError(res, 403, 'ORIGIN_REJECTED', 'Origin not allowed');
            const token = fromBody || fromCookie;
            if (token) {
                const found = await this.adapter.findRefreshToken(hashRefreshToken(token));
                if (found) {
                    await this.adapter.revokeFamily(found.familyId, 'logout');
                    await this._audit(req, { actorId: found.userId, action: 'auth.logout', targetType: 'session', targetId: found.familyId });
                }
            }
            cookies.clearSessionCookies(res, this.env);
            return res.json({ message: 'Logged out successfully' });
        }));

        r.post('/logout-all', auth, handle('Logout-all', async (req, res) => {
            await this.adapter.revokeAllUserSessions(req.user.id, 'logout_all');
            await this._audit(req, { actorId: req.user.id, actorRole: req.user.role, action: 'auth.logout_all', targetType: 'user', targetId: req.user.id });
            cookies.clearSessionCookies(res, this.env);
            return res.json({ message: 'All sessions revoked' });
        }));

        r.get('/me', auth, handle('Me', async (req, res) => {
            const db = await this.adapter.getUserById(req.user.id);
            const factor = await this.adapter.getMfaFactor(req.user.id);
            return res.json({
                user: safeUser(db),
                session: { amr: req.user.amr, mfaEnabled: Boolean(factor && factor.confirmed_at), mfaVerified: req.user.mfa },
                ...(req.authSource === 'cookie' ? { csrfToken: issueCsrfToken(req.user.sid, this.env) } : {}),
            });
        }));

        // ── Email verification ────────────────────────────────────────────────

        r.post('/verify-email', authLimiter, auth, handle('Verify-email', async (req, res) => {
            const { code } = req.body || {};
            if (typeof code !== 'string' || !code) return sendError(res, 400, 'VALIDATION', 'code is required');
            const ok = await this.adapter.consumeEmailVerification(req.user.id, code.trim());
            if (!ok) return sendError(res, 400, 'CODE_INVALID', 'Invalid or expired verification code');
            await this._audit(req, { actorId: req.user.id, action: 'auth.email_verified', targetType: 'user', targetId: req.user.id });
            return res.json({ message: 'Email verified successfully' });
        }));

        r.post('/resend-verification', strictLimiter, auth, handle('Resend-verification', async (req, res) => {
            const user = await this.adapter.getUserById(req.user.id);
            if (user.is_email_verified) return sendError(res, 400, 'ALREADY_VERIFIED', 'Email is already verified');
            const code = await this.adapter.createEmailVerification(user.id);
            await this.email.sendVerificationEmail(user.email, { name: user.first_name || user.email, code, appName: this.appName });
            return res.json({ message: 'Verification email sent' });
        }));

        // ── Passwords ─────────────────────────────────────────────────────────

        r.post('/forgot-password', strictLimiter, handle('Forgot-password', async (req, res) => {
            const { email } = req.body || {};
            if (typeof email !== 'string' || !email) return sendError(res, 400, 'VALIDATION', 'email is required');
            const user = await this.adapter.getUserByEmail(email);
            if (user && user.status === 'active') {
                const token = await this.adapter.createPasswordResetToken(user.id);
                const resetUrl = `${frontendUrl(this.env.FRONTEND_URL)}/reset-password?token=${encodeURIComponent(token)}`;
                try {
                    await this.email.sendPasswordResetEmail(user.email, { name: user.first_name || user.email, resetUrl, appName: this.appName });
                } catch (e) {
                    console.warn('[D-auth] Reset email failed:', e.message);
                }
                await this._audit(req, { actorId: user.id, action: 'auth.password_reset_requested', targetType: 'user', targetId: user.id });
            }
            // Same answer whether or not the account exists.
            return res.json({ message: 'If that email exists, a reset link has been sent.' });
        }));

        r.post('/reset-password', strictLimiter, handle('Reset-password', async (req, res) => {
            const { token, password } = req.body || {};
            if (typeof token !== 'string' || typeof password !== 'string') return sendError(res, 400, 'VALIDATION', 'token and password are required');
            const pending = await this.adapter.findPasswordResetToken(token);
            if (!pending) return sendError(res, 400, 'TOKEN_INVALID', 'Invalid or expired reset token');
            const user = await this.adapter.getUserById(pending.user_id);
            const problems = await validateNewPassword(password, user || {}, { env: this.env, fetchImpl: this.fetchImpl });
            if (problems.length) return weakPassword(res, problems);

            const record = await this.adapter.consumePasswordResetToken(token);
            if (!record) return sendError(res, 400, 'TOKEN_INVALID', 'Invalid or expired reset token');
            await this.adapter.updatePassword(record.user_id, normalizePassword(password));
            await this._audit(req, { actorId: record.user_id, action: 'auth.password_reset', targetType: 'user', targetId: record.user_id });
            cookies.clearSessionCookies(res, this.env);
            return res.json({ message: 'Password reset successfully. Please log in again.' });
        }));

        r.patch('/change-password', authLimiter, auth, handle('Change-password', async (req, res) => {
            const { currentPassword, newPassword } = req.body || {};
            if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') return sendError(res, 400, 'VALIDATION', 'currentPassword and newPassword are required');
            const user = await this.adapter.getUserById(req.user.id);
            if (!(await this._checkPassword(user, currentPassword))) {
                await this._countFailure(req, user, 'auth.password_change_failed');
                return sendError(res, 401, 'INVALID_CREDENTIALS', 'Current password is incorrect');
            }
            const problems = await validateNewPassword(newPassword, user, { env: this.env, fetchImpl: this.fetchImpl });
            if (problems.length) return weakPassword(res, problems);

            await this.adapter.updatePassword(user.id, normalizePassword(newPassword)); // ends every session
            await this._audit(req, { actorId: user.id, actorRole: user.role, action: 'auth.password_changed', targetType: 'user', targetId: user.id });
            // Keep this device signed in with a fresh session; every other device must sign in again.
            const fresh = await this.adapter.getUserById(user.id);
            const body = await this._startSession(req, res, fresh, req.user.amr, this._delivery(req));
            return res.json({ message: 'Password changed. Other devices have been signed out.', ...body });
        }));

        // ── Two-step verification (TOTP, RFC 6238) ────────────────────────────

        r.get('/mfa/status', auth, handle('MFA status', async (req, res) => {
            const factor = await this.adapter.getMfaFactor(req.user.id);
            const enabled = Boolean(factor && factor.confirmed_at);
            return res.json({
                enabled,
                pending: Boolean(factor && !factor.confirmed_at),
                recoveryCodesRemaining: enabled ? await this.adapter.countRecoveryCodes(req.user.id) : 0,
                sessionVerified: req.user.mfa,
            });
        }));

        r.post('/mfa/totp/setup', authLimiter, auth, handle('MFA setup', async (req, res) => {
            const existing = await this.adapter.getMfaFactor(req.user.id);
            if (existing && existing.confirmed_at) return sendError(res, 409, 'MFA_ALREADY_ENABLED', 'Two-step verification is already on');
            const secret = generateSecret();
            await this.adapter.savePendingMfaFactor(req.user.id, encrypt(secret, this._mfaKey()));
            return res.json({ secret, otpauthUrl: otpauthUri({ secret, accountName: req.user.email, issuer: this.appName }) });
        }));

        r.post('/mfa/totp/confirm', authLimiter, auth, handle('MFA confirm', async (req, res) => {
            const { code } = req.body || {};
            const factor = await this.adapter.getMfaFactor(req.user.id);
            if (!factor) return sendError(res, 400, 'MFA_NOT_STARTED', 'Start the set-up first');
            if (factor.confirmed_at) return sendError(res, 409, 'MFA_ALREADY_ENABLED', 'Two-step verification is already on');
            const step = verifyTotp(decrypt(factor.secret_enc, this._mfaKey()), code);
            if (step === null || !(await this.adapter.useMfaStep(req.user.id, step))) {
                return sendError(res, 400, 'MFA_INVALID', 'That code is not valid. Check the time on your phone and try again.');
            }
            await this.adapter.confirmMfaFactor(req.user.id);
            const recoveryCodes = await this._newRecoveryCodes(req.user.id);
            // The person just proved they hold the authenticator, so this session counts as verified.
            const amr = [...new Set([...(req.user.amr || []), 'otp', 'mfa'])];
            await this.adapter.setFamilyAmr(req.user.sid, amr);
            const tokens = await this._reissueAccess(req, res, req.user.id, req.user.sid, amr);
            await this._audit(req, { actorId: req.user.id, actorRole: req.user.role, action: 'auth.mfa_enabled', targetType: 'user', targetId: req.user.id });
            return res.json({ message: 'Two-step verification is on', recoveryCodes, amr, ...tokens });
        }));

        r.post('/mfa/recovery-codes', strictLimiter, auth, handle('Recovery codes', async (req, res) => {
            const { code } = req.body || {};
            const method = await this._verifySecondFactor(req.user.id, { code });
            if (!method) return sendError(res, 400, 'MFA_INVALID', 'That code is not valid');
            const recoveryCodes = await this._newRecoveryCodes(req.user.id);
            await this._audit(req, { actorId: req.user.id, action: 'auth.mfa_recovery_codes_regenerated', targetType: 'user', targetId: req.user.id });
            return res.json({ recoveryCodes });
        }));

        r.post('/mfa/disable', strictLimiter, auth, handle('MFA disable', async (req, res) => {
            const { password, code, recoveryCode } = req.body || {};
            const user = await this.adapter.getUserById(req.user.id);
            // Accounts that only sign in with Google or Facebook have no password; the second factor alone is checked.
            const passwordOk = user.password_hash ? await this._checkPassword(user, password) : true;
            const method = passwordOk ? await this._verifySecondFactor(user.id, { code, recoveryCode }) : null;
            if (!passwordOk || !method) {
                await this._countFailure(req, user, 'auth.mfa_disable_failed');
                return sendError(res, 401, 'INVALID_CREDENTIALS', 'Password or code is incorrect');
            }
            await this.adapter.deleteMfaFactor(user.id);
            await this.adapter.revokeAllUserSessions(user.id, 'mfa_disabled');
            await this._audit(req, { actorId: user.id, actorRole: user.role, action: 'auth.mfa_disabled', targetType: 'user', targetId: user.id });
            const fresh = await this.adapter.getUserById(user.id);
            const amr = (req.user.amr || []).filter((v) => v !== 'otp' && v !== 'mfa');
            const body = await this._startSession(req, res, fresh, amr, this._delivery(req));
            return res.json({ message: 'Two-step verification is off. Other devices have been signed out.', ...body });
        }));

        // ── OAuth hand-off ────────────────────────────────────────────────────

        // Which social sign-ins are switched on, for the sign-in screens: {google, facebook, microsoft, apple}.
        r.get('/providers', (req, res) => {
            const enabled = { google: false, facebook: false, microsoft: false, apple: false };
            for (const plugin of this.plugins) {
                enabled[plugin.name] = typeof plugin.isEnabled === 'function' ? Boolean(plugin.isEnabled()) : true;
            }
            res.set('Cache-Control', 'public, max-age=300');
            return res.json(enabled);
        });

        // Where a mobile sign-in ends; the app's web view reads the code from the address and closes.
        r.get('/oauth/app-complete', (req, res) => {
            res.set('Cache-Control', 'no-store');
            res.type('html').send('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
                + '<title>Signing in</title><p style="font-family:sans-serif;text-align:center;margin-top:3rem">Return to the app to finish signing in.</p>');
        });

        r.post('/oauth/exchange', authLimiter, handle('OAuth exchange', async (req, res) => {
            const { code, verifier } = req.body || {};
            const names = cookies.cookieNames(this.env);
            const binding = cookies.readCookie(req, names.oauthBinding);
            res.clearCookie(names.oauthBinding, { path: '/auth/oauth', httpOnly: true, secure: cookies.cookieSecure(this.env), sameSite: 'lax' });
            if (typeof code !== 'string' || !code) return sendError(res, 400, 'VALIDATION', 'code is required');
            if (verifier !== undefined && typeof verifier !== 'string') return sendError(res, 400, 'VALIDATION', 'verifier must be a string');
            if (!this._originAllowed(req)) return sendError(res, 403, 'ORIGIN_REJECTED', 'Origin not allowed');

            // The browser proves itself with the binding cookie; the mobile app with the verifier it started with.
            const appMode = typeof verifier === 'string';
            const proof = appMode ? verifier : binding;
            const entry = await this.codeStore.take(code);
            if (!entry || !proof || (entry.mode === 'app') !== appMode || sha256Hex(proof) !== entry.bindingHash) {
                return sendError(res, 401, 'OAUTH_CODE_INVALID', 'Sign-in link is invalid or expired. Please try again.');
            }
            const user = await this.adapter.getUserById(entry.userId);
            if (!user || user.status !== 'active') return sendError(res, 403, 'ACCOUNT_DISABLED', 'This account is not active.');
            const body = await this._mfaChallengeOrSession(req, res, user, ['fed'], appMode ? 'body' : 'cookie');
            if (!body.mfaRequired) {
                await this._audit(req, { actorId: user.id, actorRole: user.role, action: 'auth.login_succeeded', targetType: 'user', targetId: user.id, metadata: { method: entry.provider || 'oauth' } });
            }
            return res.json(body);
        }));

        r.get('/failure', (req, res) => sendError(res, 401, 'OAUTH_FAILED', 'OAuth authentication failed'));

        for (const plugin of this.plugins) {
            plugin.registerStrategy(this.passport);
            plugin.registerRoutes(this.router, this.passport, {
                onSuccess: (rawProfile, res, req, opts) => this._handleOAuthSuccess(rawProfile, plugin, res, req, opts),
                onFailure: this.onFailure || ((err, res) => sendError(res, 401, 'OAUTH_FAILED', 'OAuth authentication failed')),
                onFailureRedirect: (res, reason) => this._oauthFailureRedirect(res, reason),
                env: this.env,
            });
        }
    }
}

module.exports = { AuthManager, DEFAULTS };
