import { ConfigService } from '@nestjs/config';
import { createHash, createPublicKey, verify } from 'crypto';
import {
  CROCKFORD,
  generateCertificateNumber,
  normaliseCertificateNumber,
} from './certificate-number';
import { CredentialSignerService } from './credential-signer.service';
import {
  buildOpenBadgeCredential,
  credentialJwtPayload,
  hashedEmailIdentity,
  OB_CONTEXT,
} from './open-badge';

const config = (values: Record<string, string | undefined>) =>
  ({ get: (k: string) => values[k] }) as unknown as ConfigService;

describe('certificate numbers', () => {
  it('are 80 random bits in Crockford base32, grouped for reading', () => {
    const n = generateCertificateNumber();
    expect(n).toMatch(/^AXM-[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/);
    const seen = new Set(
      Array.from({ length: 2000 }, () => generateCertificateNumber()),
    );
    expect(seen.size).toBe(2000);
  });

  it('encode the bytes exactly', () => {
    const zeros = generateCertificateNumber(() => Buffer.alloc(10));
    expect(zeros).toBe('AXM-0000-0000-0000-0000');
    const ones = generateCertificateNumber(() => Buffer.alloc(10, 0xff));
    expect(ones).toBe(`AXM-${CROCKFORD[31].repeat(4)}-ZZZZ-ZZZZ-ZZZZ`);
  });

  it('forgive look-alike letters and case, and keep old numbers as they are', () => {
    expect(normaliseCertificateNumber(' axm-o1il-abcd-efgh-jkmn ')).toBe(
      'AXM-0111-ABCD-EFGH-JKMN',
    );
    expect(normaliseCertificateNumber('AXM-MJ8K2P1Q-4821')).toBe(
      'AXM-MJ8K2P1Q-4821',
    );
  });
});

describe('credential signing', () => {
  const signer = new CredentialSignerService(config({ NODE_ENV: 'test' }));

  it('refuses to start without a key in production', () => {
    expect(
      () => new CredentialSignerService(config({ NODE_ENV: 'production' })),
    ).toThrow(/CREDENTIAL_SIGNING_KEY/);
  });

  it('publishes a JWK whose kid is its RFC 7638 thumbprint', () => {
    const { e, n, kid } = signer.jwk;
    const expected = createHash('sha256')
      .update(JSON.stringify({ e, kty: 'RSA', n }))
      .digest('base64url');
    expect(kid).toBe(expected);
    expect(signer.jwk).toMatchObject({ kty: 'RSA', alg: 'RS256', use: 'sig' });
  });

  it('signs RS256 JWTs that verify with the published key alone', () => {
    const jwt = signer.sign({ hello: 'world' });
    const [h, p, s] = jwt.split('.');
    const header = JSON.parse(Buffer.from(h, 'base64url').toString());
    expect(header).toMatchObject({
      alg: 'RS256',
      typ: 'JWT',
      kid: signer.keyId,
    });
    const key = createPublicKey({
      key: { kty: 'RSA', n: signer.jwk.n, e: signer.jwk.e },
      format: 'jwk',
    });
    expect(
      verify(
        'sha256',
        Buffer.from(`${h}.${p}`),
        key,
        Buffer.from(s, 'base64url'),
      ),
    ).toBe(true);
    expect(signer.verify(jwt)).toEqual({ hello: 'world' });
  });

  it('rejects tampered or foreign tokens', () => {
    const jwt = signer.sign({ score: 1 });
    const [h, , s] = jwt.split('.');
    const forged = `${h}.${Buffer.from(JSON.stringify({ score: 100 })).toString('base64url')}.${s}`;
    expect(signer.verify(forged)).toBeNull();
    const other = new CredentialSignerService(config({ NODE_ENV: 'test' }));
    expect(signer.verify(other.sign({ score: 1 }))).toBeNull();
    expect(signer.verify('not.a.jwt')).toBeNull();
  });
});

describe('Open Badges 3.0 credential', () => {
  const credential = buildOpenBadgeCredential({
    credentialId: '6f1c9a4e-1b2d-4c3e-9f00-112233445566',
    certificateNumber: 'AXM-0000-1111-2222-3333',
    issuedAt: new Date('2026-12-15T08:30:00.123Z'),
    apiBaseUrl: 'https://api.axumia.com',
    webBaseUrl: 'https://learn.axumia.com',
    issuerName: 'Axumia Learnings',
    recipientName: 'Selam Bekele',
    recipientEmail: 'Selam@Example.com',
    courseId: '0a0b0c0d-0000-4000-8000-000000000001',
    courseTitle: 'Intro to Data',
    courseDescription: null,
    courseVersion: 3,
    instructorName: 'Abebe Kebede',
    salt: 'abc123',
  });

  it('has the VC 2.0 and OB 3.0 shape', () => {
    expect(credential['@context']).toEqual(OB_CONTEXT);
    expect(credential.type).toEqual([
      'VerifiableCredential',
      'OpenBadgeCredential',
    ]);
    expect(credential.id).toBe('urn:uuid:6f1c9a4e-1b2d-4c3e-9f00-112233445566');
    expect(credential.validFrom).toBe('2026-12-15T08:30:00Z');
    expect(credential.issuer.id).toBe(
      'https://api.axumia.com/api/credentials/issuer',
    );
    expect(credential.credentialSubject.type).toEqual(['AchievementSubject']);
    expect(credential.credentialSubject.achievement).toMatchObject({
      type: ['Achievement'],
      achievementType: 'Course',
      name: 'Intro to Data',
      version: '3',
    });
  });

  it('never publishes the email, only a salted hash of it', () => {
    const text = JSON.stringify(credential).toLowerCase();
    expect(text).not.toContain('selam@example.com');
    expect(credential.credentialSubject.identifier[0]).toEqual(
      hashedEmailIdentity('selam@example.com', 'abc123'),
    );
    expect(credential.credentialSubject.identifier[0].identityHash).toBe(
      'sha256$' +
        createHash('sha256').update('selam@example.comabc123').digest('hex'),
    );
  });

  it('adds the JWT registered claims that OB 3.0 requires', () => {
    const payload = credentialJwtPayload(credential);
    expect(payload).toMatchObject({
      iss: credential.issuer.id,
      jti: credential.id,
      nbf: Date.UTC(2026, 11, 15, 8, 30, 0) / 1000,
    });
    expect(payload.sub).toBe(
      credential.credentialSubject.identifier[0].identityHash,
    );
  });
});
