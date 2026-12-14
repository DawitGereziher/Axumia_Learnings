const crypto = require('crypto');

/** SHA-256 of a string, as lower-case hex. Used to store opaque secrets (refresh tokens, reset tokens). */
function sha256Hex(value) {
    return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex');
}

/** A URL-safe random secret with `bytes` bytes of entropy. */
function randomToken(bytes = 32) {
    return crypto.randomBytes(bytes).toString('base64url');
}

/** Constant-time string comparison that does not leak the length of the expected value. */
function safeEqual(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string') return false;
    const ha = crypto.createHash('sha256').update(a).digest();
    const hb = crypto.createHash('sha256').update(b).digest();
    return crypto.timingSafeEqual(ha, hb) && a.length === b.length;
}

/**
 * Root key material for D-auth's own secrets (MFA encryption, CSRF signing).
 * Production requires ENCRYPTION_KEY (64 hex chars, validated by the API's config module).
 * Development falls back to JWT_SECRET so a fresh checkout works without extra setup.
 */
function rootKey(env = process.env) {
    if (env.ENCRYPTION_KEY && /^[0-9a-fA-F]{64}$/.test(env.ENCRYPTION_KEY)) {
        return Buffer.from(env.ENCRYPTION_KEY, 'hex');
    }
    if (env.NODE_ENV === 'production') {
        throw new Error('FATAL: ENCRYPTION_KEY (64 hex characters) is required in production');
    }
    const fallback = env.JWT_SECRET || 'dev-only-d-auth-key-material';
    return crypto.createHash('sha256').update(`d-auth-dev:${fallback}`).digest();
}

/** Derive an independent 32-byte key for one purpose (HKDF-SHA256, RFC 5869). */
function deriveKey(purpose, env = process.env) {
    return Buffer.from(crypto.hkdfSync('sha256', rootKey(env), Buffer.alloc(0), `d-auth:${purpose}`, 32));
}

/** AES-256-GCM encrypt. Output: v1.<iv>.<tag>.<ciphertext>, all base64url. */
function encrypt(plaintext, key) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const ct = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
    return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), ct.toString('base64url')].join('.');
}

function decrypt(payload, key) {
    const [version, iv, tag, ct] = String(payload).split('.');
    if (version !== 'v1' || !iv || !tag || !ct) throw new Error('Unsupported ciphertext format');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(ct, 'base64url')), decipher.final()]).toString('utf8');
}

module.exports = { sha256Hex, randomToken, safeEqual, deriveKey, encrypt, decrypt };
