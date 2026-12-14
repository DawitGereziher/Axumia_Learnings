const test = require('node:test');
const assert = require('node:assert/strict');
const { createRateLimitBypass } = require('../utils/rateLimitBypass');

const KEY = 'k'.repeat(40);
const req = (value) => ({ headers: value === undefined ? {} : { 'x-internal-test-key': value } });

test('never skips when no key is configured (no built-in default)', () => {
    const skip = createRateLimitBypass({ NODE_ENV: 'development' });
    assert.equal(skip(req('axumia-internal-regression-key-2026')), false);
});

test('never skips in production, even with a key and a matching header', () => {
    const skip = createRateLimitBypass({ NODE_ENV: 'production', INTERNAL_TEST_KEY: KEY });
    assert.equal(skip(req(KEY)), false);
});

test('ignores keys shorter than 32 characters', () => {
    const skip = createRateLimitBypass({ NODE_ENV: 'test', INTERNAL_TEST_KEY: 'short-key' });
    assert.equal(skip(req('short-key')), false);
});

test('skips only for the exact configured key outside production', () => {
    const skip = createRateLimitBypass({ NODE_ENV: 'test', INTERNAL_TEST_KEY: KEY });
    assert.equal(skip(req(KEY)), true);
    assert.equal(skip(req(KEY + 'x')), false);
    assert.equal(skip(req('')), false);
    assert.equal(skip(req(undefined)), false);
    assert.equal(skip(req(['array'])), false);
    assert.equal(skip(undefined), false);
});
