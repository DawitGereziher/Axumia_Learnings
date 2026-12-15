const crypto = require('crypto');

const HEADER = 'x-internal-test-key';
const MIN_KEY_LENGTH = 32;

/**
 * Builds the `skip(req)` function used by express-rate-limit.
 *
 * The bypass exists only so automated regression runs are not throttled. It is:
 *   - off unless INTERNAL_TEST_KEY is configured (there is no built-in default key),
 *   - off whenever NODE_ENV is "production", whatever else is configured,
 *   - off when the configured key is shorter than 32 characters,
 *   - compared in constant time.
 *
 * @param {Record<string, string | undefined>} [env=process.env]
 * @returns {(req: { headers?: Record<string, unknown> }) => boolean}
 */
function createRateLimitBypass(env = process.env) {
    const key = env.INTERNAL_TEST_KEY || '';
    const enabled = env.NODE_ENV !== 'production' && key.length >= MIN_KEY_LENGTH;

    if (!enabled) return () => false;

    const expected = crypto.createHash('sha256').update(key).digest();

    return (req) => {
        const provided = req && req.headers ? req.headers[HEADER] : undefined;
        if (typeof provided !== 'string' || provided.length === 0) return false;
        const actual = crypto.createHash('sha256').update(provided).digest();
        return crypto.timingSafeEqual(actual, expected);
    };
}

module.exports = { createRateLimitBypass, RATE_LIMIT_BYPASS_HEADER: HEADER };
