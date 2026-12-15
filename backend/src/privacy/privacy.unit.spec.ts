import {
  ageOn,
  classifyAge,
  isPlausibleBirthDate,
  parseIsoDate,
  todayIn,
} from './age';
import { resolveConsents } from './consent/consent.service';
import { maskEmail } from './age/age-gate.service';
import { participationGateOn } from './age/participation.guard';
import { maskedApplication, scrubRow } from './export/data-export.service';
import { erasedEmail } from './deletion/account-deletion.service';

const d = (s: string) => parseIsoDate(s)!;
const limits = { minAge: 13, consentAge: 16 };

describe('privacy helpers', () => {
  it('reads only real calendar dates', () => {
    expect(parseIsoDate('2010-02-28')).toEqual({
      year: 2010,
      month: 2,
      day: 28,
    });
    expect(parseIsoDate('2010-02-30')).toBeNull();
    expect(parseIsoDate('2010-2-3')).toBeNull();
    expect(parseIsoDate(20100203)).toBeNull();
  });

  it('counts a 29 February birthday from 1 March in other years', () => {
    expect(ageOn(d('2008-02-29'), d('2024-02-28'))).toBe(15);
    expect(ageOn(d('2008-02-29'), d('2024-02-29'))).toBe(16);
    expect(ageOn(d('2009-02-28'), d('2025-02-28'))).toBe(16);
    expect(ageOn(d('2008-02-29'), d('2025-02-28'))).toBe(16);
    expect(ageOn(d('2008-02-29'), d('2023-02-28'))).toBe(14);
    expect(ageOn(d('2008-02-29'), d('2023-03-01'))).toBe(15);
  });

  it('puts learners in the right band on the day of their birthday', () => {
    expect(classifyAge(d('2013-12-15'), d('2026-12-14'), limits)).toBe(
      'too_young',
    );
    expect(classifyAge(d('2013-12-15'), d('2026-12-15'), limits)).toBe('minor');
    expect(classifyAge(d('2010-12-16'), d('2026-12-15'), limits)).toBe('minor');
    expect(classifyAge(d('2010-12-15'), d('2026-12-15'), limits)).toBe('adult');
  });

  it('rejects birth dates in the future or more than 120 years ago', () => {
    const today = d('2026-12-15');
    expect(isPlausibleBirthDate(d('2026-12-16'), today)).toBe(false);
    expect(isPlausibleBirthDate(d('1900-01-01'), today)).toBe(false);
    expect(isPlausibleBirthDate(d('1990-06-01'), today)).toBe(true);
  });

  it('uses the Addis Ababa calendar day', () => {
    // 22:30 UTC on 31 December is already 1 January in Addis Ababa (UTC+3)
    expect(todayIn(undefined, new Date('2026-12-31T22:30:00Z'))).toEqual({
      year: 2027,
      month: 1,
      day: 1,
    });
  });

  it('takes the newest consent per purpose', () => {
    const at = (s: string) => new Date(s);
    const current = resolveConsents([
      {
        purpose: 'marketing_email',
        granted: true,
        version: null,
        recorded_at: at('2026-01-01'),
        source: 'signup',
      },
      {
        purpose: 'marketing_email',
        granted: false,
        version: null,
        recorded_at: at('2026-06-01'),
        source: 'settings',
      },
      {
        purpose: 'terms',
        granted: true,
        version: 'v1',
        recorded_at: at('2026-01-01'),
        source: 'signup',
      },
    ]);
    expect(current.marketing_email.granted).toBe(false);
    expect(current.terms.version).toBe('v1');
  });

  it('masks addresses and identity numbers', () => {
    expect(maskEmail('parent@example.com')).toBe('p•••@example.com');
    expect(
      maskedApplication({
        legal_name: 'A',
        fayda_fan_number: '1234 5678 9012',
        tin_number: null,
      }),
    ).toMatchObject({
      legal_name: 'A',
      fayda_fan_number: '••••9012',
      tin_number: null,
    });
    expect(erasedEmail('abc')).toBe('deleted-abc@deleted.invalid');
  });

  it('drops hashes, tokens and encrypted columns from exported rows', () => {
    const row = scrubRow({
      id: '1',
      token_hash: 'x',
      secret_enc: 'x',
      destination_encrypted: 'x',
      destination_fingerprint: 'x',
      account_details: '0911',
      access_token: 'x',
      destination_masked: 'Telebirr ••••5678',
      amount: { toFixed: () => '1.00', toString: () => '1.00' },
      big: 5n,
      at: new Date(0),
    });
    expect(Object.keys(row).sort()).toEqual([
      'amount',
      'at',
      'big',
      'destination_masked',
      'id',
    ]);
    expect(row.amount).toBe('1.00');
    expect(row.big).toBe('5');
  });

  it('keeps the participation check on unless switched off', () => {
    expect(participationGateOn(undefined)).toBe(true);
    expect(participationGateOn('on')).toBe(true);
    expect(participationGateOn('OFF')).toBe(false);
  });
});
