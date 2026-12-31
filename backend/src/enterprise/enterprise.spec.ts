import { generateKeyPairSync } from 'crypto';
import { signRs256 } from '../common/jws';
import {
  formatBirr,
  invoiceLines,
  invoiceNumber,
  monthsBetween,
  validTin,
} from './billing';
import {
  domainOf,
  normaliseDomain,
  pkceChallenge,
  validIssuer,
  verifyIdToken,
} from './oidc';
import { applyPatch, parseFilter, readUser, toScimUser } from './scim';

describe('seat invoices', () => {
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  it('counts whole months of a period', () => {
    expect(monthsBetween(d('2027-01-01'), d('2027-01-31'))).toBe(1);
    expect(monthsBetween(d('2027-01-01'), d('2027-12-31'))).toBe(12);
    expect(monthsBetween(d('2027-01-15'), d('2027-04-14'))).toBe(3);
  });
  it('adds 15% VAT on seats times months', () => {
    const l = invoiceLines(20, 15_000, d('2027-01-01'), d('2027-03-31'), 1500);
    expect(l.subtotal_cents).toBe(20 * 15_000 * 3);
    expect(l.vat_cents).toBe(135_000);
    expect(l.total_cents).toBe(1_035_000);
  });
  it('numbers, TINs and amounts', () => {
    expect(invoiceNumber(2027, 42)).toBe('AXM-2027-000042');
    expect(validTin('0012345678')).toBe(true);
    expect(validTin('12345')).toBe(false);
    expect(formatBirr(1_035_000)).toBe('10,350.00');
  });
});

describe('SCIM shapes', () => {
  it('reads only the two filters directories send', () => {
    expect(parseFilter('userName eq "hana@school.et"')).toEqual({
      field: 'userName',
      value: 'hana@school.et',
    });
    expect(parseFilter('externalId eq "a\\"b"')).toEqual({
      field: 'externalId',
      value: 'a"b',
    });
    expect(parseFilter('displayName co "x"')).toBe('bad');
    expect(parseFilter(undefined)).toBeNull();
  });
  it('reads a user and its primary email', () => {
    const u = readUser({
      userName: 'Hana@School.et',
      name: { givenName: 'Hana', familyName: 'Tesfaye' },
      emails: [
        { value: 'other@x.et' },
        { value: 'HANA@school.et', primary: true },
      ],
      active: true,
    });
    expect(u).toMatchObject({
      userName: 'Hana@School.et',
      email: 'hana@school.et',
      givenName: 'Hana',
      active: true,
    });
  });
  it('applies Entra and Okta style patches', () => {
    expect(
      applyPatch({
        Operations: [{ op: 'Replace', path: 'active', value: 'False' }],
      }),
    ).toEqual({ active: false });
    expect(
      applyPatch({
        Operations: [
          { op: 'replace', value: { active: false, 'name.givenName': 'Abel' } },
        ],
      }),
    ).toEqual({
      active: false,
      givenName: 'Abel',
    });
    expect(applyPatch({ Operations: [{ op: 'remove', path: 'emails' }] })).toBe(
      'bad',
    );
  });
  it('shows a pending person as inactive', () => {
    const now = new Date('2027-01-01T00:00:00Z');
    const r = toScimUser(
      {
        id: 'x',
        external_id: null,
        user_name: 'a@b.et',
        state: 'pending',
        created_at: now,
        updated_at: now,
        user: { first_name: null, last_name: null, email: 'a@b.et' },
      },
      'https://api.example.test/api',
    );
    expect(r.active).toBe(false);
    expect(r.meta.location).toBe(
      'https://api.example.test/api/scim/v2/Users/x',
    );
  });
});

describe('OpenID Connect checks', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1' };
  const now = () => Math.floor(Date.now() / 1000);
  const base = () => ({
    nonce: 'n1',
    email: 'Hana@School.et',
    email_verified: true,
    iss: 'https://idp.example.test',
    aud: 'client-1',
    sub: 'sub-1',
    iat: now(),
    exp: now() + 300,
  });
  const sign = (claims: Record<string, unknown> = {}, key = privateKey) =>
    signRs256({ ...base(), ...claims }, key, { kid: 'k1' });
  const expect1 = {
    issuer: 'https://idp.example.test',
    audience: 'client-1',
    nonce: 'n1',
  };

  it('accepts a good token', () => {
    const c = verifyIdToken(sign(), [jwk], expect1);
    expect(c).toMatchObject({
      sub: 'sub-1',
      email: 'hana@school.et',
      emailVerified: true,
    });
  });
  it('refuses a wrong nonce, audience, issuer or key', () => {
    expect(() =>
      verifyIdToken(sign({ nonce: 'other' }), [jwk], expect1),
    ).toThrow(/nonce/);
    expect(() =>
      verifyIdToken(sign({ aud: 'client-2' }), [jwk], expect1),
    ).toThrow();
    expect(() =>
      verifyIdToken(sign({ iss: 'https://evil.test' }), [jwk], expect1),
    ).toThrow();
    expect(() =>
      verifyIdToken(sign({ exp: now() - 600 }), [jwk], expect1),
    ).toThrow(/expired/);
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
    expect(() =>
      verifyIdToken(sign({}, other.privateKey), [jwk], expect1),
    ).toThrow(/signature/);
    const [h, b] = sign().split('.');
    const hs = `${Buffer.from(JSON.stringify({ alg: 'HS256', kid: 'k1' })).toString('base64url')}.${b}.${h}`;
    expect(() => verifyIdToken(hs, [jwk], expect1)).toThrow(/algorithm/);
  });
  it('checks issuers and domains', () => {
    expect(validIssuer('https://login.microsoftonline.com/x/v2.0', true)).toBe(
      true,
    );
    expect(validIssuer('http://localhost:9000', true)).toBe(false);
    expect(validIssuer('http://localhost:9000', false)).toBe(true);
    expect(normaliseDomain('@School.edu.et')).toBe('school.edu.et');
    expect(normaliseDomain('not a domain')).toBeNull();
    expect(domainOf('a@b.et')).toBe('b.et');
    expect(pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });
});
