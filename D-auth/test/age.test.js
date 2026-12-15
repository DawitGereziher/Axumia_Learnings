const test = require('node:test');
const assert = require('node:assert/strict');
const { ageOn, parseIsoDate, classifyBirthDate, todayIn } = require('../utils/age');

test('age matches the backend rules, including 29 February', () => {
    const d = parseIsoDate;
    assert.equal(ageOn(d('2008-02-29'), d('2023-02-28')), 14);
    assert.equal(ageOn(d('2008-02-29'), d('2023-03-01')), 15);
    assert.equal(parseIsoDate('2010-02-30'), null);
    assert.deepEqual(todayIn(undefined, new Date('2026-12-31T22:30:00Z')), { year: 2027, month: 1, day: 1 });
});

test('birth dates are classified with the configured limits', () => {
    const now = new Date('2026-12-15T09:00:00Z');
    assert.equal(classifyBirthDate('2013-12-15', {}, now).band, 'minor');
    assert.equal(classifyBirthDate('2013-12-16', {}, now).band, 'too_young');
    assert.equal(classifyBirthDate('2010-12-15', {}, now).band, 'adult');
    assert.equal(classifyBirthDate('2010-12-15', { PRIVACY_CONSENT_AGE: '18' }, now).band, 'minor');
    assert.ok(classifyBirthDate('2030-01-01', {}, now).error);
    assert.ok(classifyBirthDate('1890-01-01', {}, now).error);
});
