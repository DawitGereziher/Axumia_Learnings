const crypto = require('crypto');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const OidcPlugin = require('./OidcPlugin');
const { createJwksCache, verifyIdToken, postForm } = require('../utils/oidc');

const APPLE_ISSUER = 'https://appleid.apple.com';
const AUTHORIZE_URL = 'https://appleid.apple.com/auth/authorize';
const TOKEN_URL = 'https://appleid.apple.com/auth/token';
const KEYS_URL = 'https://appleid.apple.com/auth/keys';
/** Apple refuses client secrets that live longer than six months. */
const MAX_SECRET_TTL_SEC = 15777000;

function truthy(v) {
    return v === true || v === 'true';
}

/**
 * Reads the .p8 key from Apple. Accepts the PEM as downloaded, the PEM on one line with \n escapes
 * (as many hosts need for environment variables), or just the base64 body. Returns a KeyObject.
 */
function normalizePrivateKey(raw) {
    if (raw && typeof raw === 'object' && raw.asymmetricKeyType) return raw;
    let pem = String(raw || '').trim().replace(/^["']|["']$/g, '').replace(/\\r/g, '').replace(/\\n/g, '\n').replace(/\r/g, '');
    if (!pem.includes('-----BEGIN')) {
        const body = pem.replace(/\s+/g, '');
        if (!body) throw new Error('Apple private key is empty');
        pem = `-----BEGIN PRIVATE KEY-----\n${body.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----\n`;
    }
    const key = crypto.createPrivateKey(pem);
    if (key.asymmetricKeyType !== 'ec' || (key.asymmetricKeyDetails && key.asymmetricKeyDetails.namedCurve !== 'prime256v1')) {
        throw new Error('Apple private key must be the P-256 key (.p8) from the Apple Developer portal');
    }
    return key;
}

/**
 * The client secret Apple's token endpoint expects: an ES256 JWT signed with the Sign in with Apple
 * key, kid = key ID, iss = team ID, sub = Services ID, aud = https://appleid.apple.com.
 * A fresh, short-lived one is made for each request.
 */
function createAppleClientSecret({ teamId, keyId, clientId, privateKey, now = Date.now(), ttlSec = 300 }) {
    const iat = Math.floor(now / 1000);
    const exp = iat + Math.min(Math.max(1, ttlSec), MAX_SECRET_TTL_SEC);
    return jwt.sign(
        { iss: teamId, iat, exp, aud: APPLE_ISSUER, sub: clientId },
        normalizePrivateKey(privateKey),
        { algorithm: 'ES256', keyid: keyId },
    );
}

/** The `user` form field Apple posts on the first sign-in only: {"name":{"firstName","lastName"},"email"}. */
function parseAppleUser(raw) {
    if (typeof raw !== 'string' || !raw || raw.length > 4096) return null;
    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
        return null;
    }
}

/** Maps verified Apple ID token claims (and the optional `user` field) to AuthManager's profile shape. */
function profileFromAppleClaims(claims, userField) {
    const user = parseAppleUser(userField);
    const name = (user && user.name) || {};
    const givenName = typeof name.firstName === 'string' ? name.firstName.trim().slice(0, 100) : '';
    const familyName = typeof name.lastName === 'string' ? name.lastName.trim().slice(0, 100) : '';
    // The address in the token is authoritative; the form field is only used for the name.
    const email = typeof claims.email === 'string' && claims.email.includes('@') ? claims.email.trim() : null;
    return {
        id: claims.sub,
        provider: 'apple',
        displayName: `${givenName} ${familyName}`.trim(),
        name: { givenName, familyName },
        emails: email ? [{ value: email }] : [],
        photos: [],
        _json: {
            sub: claims.sub,
            email_verified: truthy(claims.email_verified),
            is_private_email: truthy(claims.is_private_email),
        },
    };
}

/**
 * Sign in with Apple on the web (also used by the mobile app through a web view).
 * Options:
 *   clientID        the Services ID (e.g. com.axumia.signin), not the app's bundle ID
 *   teamID          Apple Developer Team ID
 *   keyID           ID of the Sign in with Apple key
 *   privateKey      contents of the .p8 key (PEM; \n escapes allowed), or
 *   privateKeyPath  path to the .p8 file
 *   callbackURL     the Return URL registered on the Services ID (https; Apple POSTs to it)
 *   fetchImpl       optional fetch (tests)
 */
class ApplePlugin extends OidcPlugin {
    constructor(options = {}) {
        super(options);
        this.privateKey = null;
        const raw = options.privateKey || (options.privateKeyPath ? safeRead(options.privateKeyPath) : null);
        if (raw && !OidcPlugin.isPlaceholder(options.clientID)) {
            try {
                this.privateKey = normalizePrivateKey(raw);
            } catch (err) {
                console.error(`[D-auth] Apple sign-in is off: ${err.message}`);
            }
        }
        this.jwks = options.jwks || createJwksCache(KEYS_URL, { fetchImpl: options.fetchImpl });
    }

    get name() { return 'apple'; }

    // Apple posts the callback from appleid.apple.com (response_mode=form_post), a cross-site POST,
    // so the state cookie must be SameSite=None, which browsers accept only with Secure.
    get callbackMethod() { return 'post'; }
    _cookieSettings() { return { secure: true, sameSite: 'none' }; }

    isConfigured() {
        const o = this.options;
        return Boolean(o.clientID && o.teamID && o.keyID && this.privateKey) && !OidcPlugin.isPlaceholder(o.clientID);
    }

    authorizationUrl({ state, nonce }) {
        const q = new URLSearchParams({
            client_id: this.options.clientID,
            redirect_uri: this.options.callbackURL,
            response_type: 'code',
            response_mode: 'form_post',
            scope: 'name email',
            state,
            nonce,
        });
        return `${AUTHORIZE_URL}?${q}`;
    }

    clientSecret(now = Date.now()) {
        return createAppleClientSecret({
            teamId: this.options.teamID,
            keyId: this.options.keyID,
            clientId: this.options.clientID,
            privateKey: this.privateKey,
            now,
        });
    }

    async exchangeCode({ code, nonce }) {
        const tokens = await postForm(TOKEN_URL, {
            client_id: this.options.clientID,
            client_secret: this.clientSecret(),
            grant_type: 'authorization_code',
            code,
            redirect_uri: this.options.callbackURL,
        }, { fetchImpl: this.options.fetchImpl });
        return verifyIdToken(tokens.id_token, {
            jwks: this.jwks,
            audience: this.options.clientID,
            issuer: APPLE_ISSUER,
            nonce,
        });
    }

    profileFromCallback(claims, params) {
        return profileFromAppleClaims(claims, params.user);
    }

    mockProfile() {
        return {
            id: 'mock-apple-user-id-54321',
            displayName: 'Selam Apple',
            emails: [{ value: 'selam.apple@example.com' }],
            provider: 'apple',
            photos: [],
        };
    }
}

function safeRead(path) {
    try {
        return fs.readFileSync(path, 'utf8');
    } catch (err) {
        console.error(`[D-auth] Could not read the Apple private key at ${path}: ${err.message}`);
        return null;
    }
}

ApplePlugin.createAppleClientSecret = createAppleClientSecret;
ApplePlugin.normalizePrivateKey = normalizePrivateKey;
ApplePlugin.profileFromAppleClaims = profileFromAppleClaims;
ApplePlugin.APPLE_ISSUER = APPLE_ISSUER;
module.exports = ApplePlugin;
