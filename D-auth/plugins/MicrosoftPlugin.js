const OidcPlugin = require('./OidcPlugin');
const { createJwksCache, verifyIdToken, postForm, pkceChallenge } = require('../utils/oidc');

/** Tenant of personal Microsoft accounts (outlook.com, hotmail.com, live.com). */
const CONSUMERS_TENANT_ID = '9188040d-6c67-4c5b-b112-36a304b66dad';
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function truthy(v) {
    return v === true || v === 1 || v === 'true' || v === '1';
}

/**
 * Maps Microsoft ID token claims to the profile shape AuthManager expects.
 *
 * The `email` claim of a work or school account is whatever an administrator typed, so it counts as
 * verified only for personal accounts or when Microsoft says the tenant owns the domain (the optional
 * `xms_edov` claim). An unverified address is never linked to an existing account (see AuthManager).
 */
function profileFromMicrosoftClaims(claims) {
    const looksLikeEmail = (v) => typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
    const fromEmailClaim = looksLikeEmail(claims.email);
    const email = fromEmailClaim ? claims.email.trim() : looksLikeEmail(claims.preferred_username) ? claims.preferred_username.trim() : null;
    const personal = claims.tid === CONSUMERS_TENANT_ID;
    const emailVerified = Boolean(email) && (personal || (fromEmailClaim && truthy(claims.xms_edov)));
    const displayName = typeof claims.name === 'string' ? claims.name.trim() : '';
    const parts = displayName.split(/\s+/).filter(Boolean);
    return {
        id: claims.sub,
        provider: 'microsoft',
        displayName,
        name: {
            givenName: claims.given_name || parts[0] || '',
            familyName: claims.family_name || parts.slice(1).join(' ') || '',
        },
        emails: email ? [{ value: email }] : [],
        photos: [],
        _json: { sub: claims.sub, tid: claims.tid, oid: claims.oid, email_verified: emailVerified },
    };
}

/**
 * Sign in with Microsoft (identity platform v2 endpoint, OpenID Connect, authorization code + PKCE).
 * Options:
 *   clientID      Application (client) ID of the app registration
 *   clientSecret  a client secret value of that registration
 *   tenant        'common' (default: work, school and personal accounts), 'organizations',
 *                 'consumers', or one directory (tenant) ID
 *   callbackURL   the redirect URI registered under "Web"
 *   fetchImpl     optional fetch (tests)
 */
class MicrosoftPlugin extends OidcPlugin {
    constructor(options = {}) {
        super(options);
        this.tenant = String(options.tenant || 'common').trim() || 'common';
        const base = `https://login.microsoftonline.com/${encodeURIComponent(this.tenant)}`;
        this.authorizeEndpoint = `${base}/oauth2/v2.0/authorize`;
        this.tokenEndpoint = `${base}/oauth2/v2.0/token`;
        this.jwks = options.jwks || createJwksCache(`${base}/discovery/v2.0/keys`, { fetchImpl: options.fetchImpl });
    }

    get name() { return 'microsoft'; }

    isConfigured() {
        return Boolean(this.options.clientID && this.options.clientSecret) && !OidcPlugin.isPlaceholder(this.options.clientID);
    }

    authorizationUrl({ state, nonce, codeVerifier }) {
        const q = new URLSearchParams({
            client_id: this.options.clientID,
            response_type: 'code',
            redirect_uri: this.options.callbackURL,
            response_mode: 'query',
            scope: 'openid profile email',
            state,
            nonce,
            code_challenge: pkceChallenge(codeVerifier),
            code_challenge_method: 'S256',
            prompt: 'select_account',
        });
        return `${this.authorizeEndpoint}?${q}`;
    }

    /** Accepts tokens from the configured tenant only: v2 tokens carry the user's own tenant in iss. */
    issuerOk(claims) {
        if (typeof claims.tid !== 'string' || !GUID.test(claims.tid)) return false;
        if (claims.iss !== `https://login.microsoftonline.com/${claims.tid}/v2.0`) return false;
        const t = this.tenant.toLowerCase();
        if (t === 'common') return true;
        if (t === 'consumers') return claims.tid === CONSUMERS_TENANT_ID;
        if (t === 'organizations') return claims.tid !== CONSUMERS_TENANT_ID;
        if (GUID.test(t)) return claims.tid.toLowerCase() === t;
        return true; // a tenant domain name: its tokens come from its own endpoint and keys
    }

    async exchangeCode({ code, nonce, codeVerifier }) {
        const tokens = await postForm(this.tokenEndpoint, {
            client_id: this.options.clientID,
            client_secret: this.options.clientSecret,
            grant_type: 'authorization_code',
            code,
            redirect_uri: this.options.callbackURL,
            code_verifier: codeVerifier,
            scope: 'openid profile email',
        }, { fetchImpl: this.options.fetchImpl });
        return verifyIdToken(tokens.id_token, {
            jwks: this.jwks,
            audience: this.options.clientID,
            issuer: (claims) => this.issuerOk(claims),
            nonce,
        });
    }

    profileFromCallback(claims) {
        return profileFromMicrosoftClaims(claims);
    }

    mockProfile() {
        return {
            id: 'mock-microsoft-user-id-54321',
            displayName: 'Aster Microsoft',
            emails: [{ value: 'aster.microsoft@example.com' }],
            provider: 'microsoft',
            photos: [{ value: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330' }],
        };
    }
}

MicrosoftPlugin.profileFromMicrosoftClaims = profileFromMicrosoftClaims;
MicrosoftPlugin.CONSUMERS_TENANT_ID = CONSUMERS_TENANT_ID;
module.exports = MicrosoftPlugin;
