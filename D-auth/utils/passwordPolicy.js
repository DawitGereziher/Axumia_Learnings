/**
 * Password rules following NIST SP 800-63B §3.1.1.2 and OWASP ASVS 5.0 V6.2:
 *  - length only, no composition rules (no "one upper case, one symbol")
 *  - at least PASSWORD_MIN_LENGTH characters (default 8, never lower), at most 64
 *  - at most 72 UTF-8 bytes, because bcrypt ignores anything beyond that
 *  - Unicode normalised with NFKC before hashing and checking
 *  - refused when common, when built from the user's own details or the product name,
 *    or when present in a known breach (Have I Been Pwned range API, k-anonymity)
 */
const crypto = require('crypto');

const ABSOLUTE_MIN = 8;
const MAX_CHARS = 64;
const MAX_BYTES = 72;

// Frequent choices from public breach corpora that are 8+ characters long
// (anything shorter is already refused by the length rule).
const COMMON = new Set([
    'password', 'password1', 'password12', 'password123', 'password1234', 'passw0rd', 'p@ssw0rd', 'p@ssword',
    '12345678', '123456789', '1234567890', '0123456789', '987654321', '11111111', '00000000', '88888888',
    '12341234', '11223344', '12344321', '123123123', '1q2w3e4r', '1q2w3e4r5t', '1qaz2wsx', 'qwertyui',
    'qwerty123', 'qwerty1234', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm123', 'iloveyou', 'iloveyou1', 'sunshine',
    'princess', 'football', 'baseball', 'superman', 'starwars', 'whatever', 'trustno1', 'welcome1',
    'welcome123', 'letmein1', 'changeme', 'admin123', 'administrator', 'computer', 'internet', 'monkey123',
    'dragon123', 'master123', 'abc12345', 'abcd1234', 'aa123456', 'a1234567', 'qazwsxedc', 'michael1',
    'jennifer', 'jordan23', 'liverpool', 'chelsea1', 'arsenal1', 'manchester', 'football1', 'samsung1',
    'iloveyou2', 'loveyou1', 'freedom1', 'shadow12', 'blink182', 'pokemon1', 'secret123', 'default1',
    'ethiopia', 'ethiopia1', 'ethiopia123', 'addisababa', 'abebe123', 'student1', 'student123', 'teacher1',
    'learning', 'education', 'school123', 'test1234', 'testtest', 'qwer1234', 'zaq12wsx', 'q1w2e3r4',
]);

const PRODUCT_WORDS = ['axumia', 'axumialearnings'];

function normalizePassword(password) {
    return typeof password === 'string' ? password.normalize('NFKC') : '';
}

function minLength(env = process.env) {
    const configured = parseInt(env.PASSWORD_MIN_LENGTH || '', 10);
    return Number.isFinite(configured) && configured > ABSOLUTE_MIN ? Math.min(configured, MAX_CHARS) : ABSOLUTE_MIN;
}

/** Synchronous rules. Returns a list of problems (empty = acceptable). */
function checkPasswordRules(password, context = {}, env = process.env) {
    const problems = [];
    if (typeof password !== 'string' || password.length === 0) return ['Password is required'];

    const pw = normalizePassword(password);
    const chars = [...pw].length;
    const min = minLength(env);
    if (chars < min) problems.push(`Password must be at least ${min} characters`);
    if (chars > MAX_CHARS) problems.push(`Password must be at most ${MAX_CHARS} characters`);
    else if (Buffer.byteLength(pw, 'utf8') > MAX_BYTES) problems.push('Password is too long; use fewer special or non-Latin characters');

    const lower = pw.toLowerCase();
    if (COMMON.has(lower)) problems.push('This password is too common; choose something less predictable');
    if (/^(.)\1+$/.test(pw)) problems.push('Password cannot be one repeated character');

    const words = [...PRODUCT_WORDS];
    const local = String(context.email || '').split('@')[0].toLowerCase();
    if (local.length >= 4) words.push(local);
    for (const n of [context.first_name, context.last_name]) {
        if (typeof n === 'string' && n.trim().length >= 4) words.push(n.trim().toLowerCase());
    }
    if (words.some((w) => lower.includes(w))) {
        problems.push('Password cannot contain your name, email address or the product name');
    }
    return problems;
}

/**
 * Have I Been Pwned "range" query. Only the first 5 hex characters of the SHA-1 leave this server,
 * and padding hides the real response size. Returns true/false, or null when the service could not be
 * reached (the caller then accepts the password; availability must not depend on a third party).
 */
async function isBreachedPassword(password, { fetchImpl = globalThis.fetch, timeoutMs = 1500 } = {}) {
    if (typeof fetchImpl !== 'function') return null;
    const sha1 = crypto.createHash('sha1').update(normalizePassword(password), 'utf8').digest('hex').toUpperCase();
    const prefix = sha1.slice(0, 5);
    const suffix = sha1.slice(5);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetchImpl(`https://api.pwnedpasswords.com/range/${prefix}`, {
            headers: { 'Add-Padding': 'true', 'User-Agent': 'd-auth-password-check' },
            signal: controller.signal,
        });
        if (!res.ok) return null;
        const body = await res.text();
        for (const line of body.split('\n')) {
            const [hashSuffix, count] = line.trim().split(':');
            if (hashSuffix === suffix && parseInt(count, 10) > 0) return true;
        }
        return false;
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

/** Full check used by registration, reset and change. Resolves to a list of problems. */
async function validateNewPassword(password, context = {}, { env = process.env, fetchImpl } = {}) {
    const problems = checkPasswordRules(password, context, env);
    if (problems.length) return problems;
    if (env.PASSWORD_BREACH_CHECK === 'false') return [];
    const breached = await isBreachedPassword(password, { fetchImpl });
    if (breached === null) {
        console.warn('[D-auth] Breached-password check unavailable; password accepted on the other rules');
    }
    return breached ? ['This password has appeared in a data breach; choose a different one'] : [];
}

module.exports = { checkPasswordRules, isBreachedPassword, validateNewPassword, normalizePassword, MAX_CHARS };
