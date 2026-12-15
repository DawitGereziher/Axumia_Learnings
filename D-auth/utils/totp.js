/**
 * TOTP (RFC 6238) on top of HOTP (RFC 4226), with RFC 4648 base32 for secrets.
 * Parameters match what every authenticator app supports: SHA-1, 6 digits, 30-second steps.
 */
const crypto = require('crypto');

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const DIGITS = 6;
const PERIOD = 30;

function base32Encode(buf) {
    let bits = 0, value = 0, out = '';
    for (const byte of buf) {
        value = (value << 8) | byte;
        bits += 8;
        while (bits >= 5) {
            out += ALPHABET[(value >>> (bits - 5)) & 31];
            bits -= 5;
        }
    }
    if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
    return out;
}

function base32Decode(str) {
    const clean = String(str).toUpperCase().replace(/[\s=-]/g, '');
    let bits = 0, value = 0;
    const out = [];
    for (const ch of clean) {
        const idx = ALPHABET.indexOf(ch);
        if (idx === -1) throw new Error('Invalid base32 character');
        value = (value << 5) | idx;
        bits += 5;
        if (bits >= 8) {
            out.push((value >>> (bits - 8)) & 255);
            bits -= 8;
        }
    }
    return Buffer.from(out);
}

/** A new 160-bit secret (RFC 4226 recommends at least 128 bits; 160 matches SHA-1's block). */
function generateSecret() {
    return base32Encode(crypto.randomBytes(20));
}

function hotp(secretBuf, counter, { digits = DIGITS, algorithm = 'sha1' } = {}) {
    const msg = Buffer.alloc(8);
    msg.writeBigUInt64BE(BigInt(counter));
    const mac = crypto.createHmac(algorithm, secretBuf).update(msg).digest();
    const offset = mac[mac.length - 1] & 0x0f;
    const bin = ((mac[offset] & 0x7f) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
    return String(bin % 10 ** digits).padStart(digits, '0');
}

function timeStep(nowMs = Date.now(), period = PERIOD) {
    return Math.floor(nowMs / 1000 / period);
}

/**
 * Check a code against the current step and one step either side (clock drift).
 * Returns the matched step number (to refuse replays), or null.
 */
function verifyTotp(secretBase32, code, { nowMs = Date.now(), window = 1, digits = DIGITS, algorithm = 'sha1' } = {}) {
    const candidate = String(code || '').replace(/\s/g, '');
    if (!new RegExp(`^\\d{${digits}}$`).test(candidate)) return null;
    const secret = base32Decode(secretBase32);
    const current = timeStep(nowMs);
    let matched = null;
    for (let i = -window; i <= window; i++) {
        const expected = hotp(secret, current + i, { digits, algorithm });
        // Compare every candidate step so timing does not reveal which one matched.
        if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(candidate)) && matched === null) {
            matched = current + i;
        }
    }
    return matched;
}

/** otpauth:// URI understood by Google Authenticator, Microsoft Authenticator, Authy, 1Password, etc. */
function otpauthUri({ secret, accountName, issuer }) {
    // Key URI format: label is "issuer:account" with a literal colon, each part URL-encoded.
    const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(accountName)}`;
    const params = new URLSearchParams({ secret, issuer, algorithm: 'SHA1', digits: String(DIGITS), period: String(PERIOD) });
    return `otpauth://totp/${label}?${params.toString()}`;
}

module.exports = { base32Encode, base32Decode, generateSecret, hotp, verifyTotp, timeStep, otpauthUri };
