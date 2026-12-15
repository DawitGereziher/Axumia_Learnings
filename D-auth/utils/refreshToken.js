const { randomToken, sha256Hex } = require('./crypto');

/** A 256-bit opaque refresh token. Only its SHA-256 hash is ever stored. */
function generateRefreshToken() {
    return randomToken(32);
}

function hashRefreshToken(token) {
    return sha256Hex(token);
}

module.exports = { generateRefreshToken, hashRefreshToken };
