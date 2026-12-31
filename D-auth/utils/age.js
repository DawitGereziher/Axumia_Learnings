'use strict';
/**
 * Age on calendar dates (YYYY-MM-DD) in the platform's day, matching backend/src/privacy/age.ts.
 * A 29 February birthday is reached on 1 March in other years.
 */
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseIsoDate(value) {
    if (typeof value !== 'string') return null;
    const m = ISO_DATE.exec(value.trim());
    if (!m) return null;
    const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const probe = new Date(Date.UTC(year, month - 1, day));
    if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;
    return { year, month, day };
}

function todayIn(timeZone = 'Africa/Addis_Ababa', now = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
    const get = (t) => Number(parts.find((p) => p.type === t).value);
    return { year: get('year'), month: get('month'), day: get('day') };
}

function ageOn(birth, on) {
    let age = on.year - birth.year;
    if (on.month < birth.month || (on.month === birth.month && on.day < birth.day)) age -= 1;
    return age;
}

function intSetting(env, name, fallback) {
    const n = Number(env[name]);
    return env[name] !== undefined && env[name] !== '' && Number.isInteger(n) && n >= 0 ? n : fallback;
}

/**
 * Returns { error } for a date that is not real, in the future or over 120 years ago,
 * { band: 'too_young' | 'minor' | 'adult', iso } otherwise.
 */
function classifyBirthDate(value, env = process.env, now = new Date()) {
    const birth = parseIsoDate(value);
    if (!birth) return { error: 'birth_date must be a date like 2005-04-17' };
    const today = todayIn(undefined, now);
    const age = ageOn(birth, today);
    const future = birth.year > today.year
        || (birth.year === today.year && (birth.month > today.month || (birth.month === today.month && birth.day > today.day)));
    if (future || age < 0 || age >= 120) return { error: 'birth_date is not a plausible date of birth' };
    const minAge = intSetting(env, 'PRIVACY_MIN_AGE', 13);
    const consentAge = intSetting(env, 'PRIVACY_CONSENT_AGE', 16);
    const band = age < minAge ? 'too_young' : age < consentAge ? 'minor' : 'adult';
    return { band, iso: value.trim(), minAge, consentAge };
}

const DEFAULT_LEGAL_VERSION = '2026-12-15';
function legalVersions(env = process.env) {
    return {
        terms: env.LEGAL_TERMS_VERSION || DEFAULT_LEGAL_VERSION,
        privacy: env.LEGAL_PRIVACY_VERSION || DEFAULT_LEGAL_VERSION,
    };
}

module.exports = { parseIsoDate, todayIn, ageOn, classifyBirthDate, legalVersions };
