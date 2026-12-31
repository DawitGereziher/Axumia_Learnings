import {
  buildBadgeCredential,
  badgeJwtPayload,
  jobMatch,
  validHandle,
} from './badge-credential';

const input = {
  credentialId: '00000000-0000-4000-8000-000000000001',
  number: 'AXM-AAAA-BBBB-CCCC-DDDD',
  issuedAt: new Date('2030-01-02T03:04:05.678Z'),
  apiBaseUrl: 'https://api.example.test',
  webBaseUrl: 'https://learn.example.test',
  issuerName: 'Axumia Learnings',
  recipientName: 'Hana T.',
  recipientEmail: 'Hana@Example.test',
  achievementKey: '11111111-1111-4111-8111-111111111111',
  title: 'Passed: Maths mock',
  description: 'A pass.',
  criteria: 'At least 50%.',
  salt: 'abc',
};

describe('badge credentials', () => {
  it('builds an Open Badges 3.0 credential for a skill, with a hashed email and no score', () => {
    const c = buildBadgeCredential({ ...input, kind: 'skill' });
    expect(c.type).toEqual(['VerifiableCredential', 'OpenBadgeCredential']);
    expect(c.validFrom).toBe('2030-01-02T03:04:05Z');
    expect(c.credentialSubject.achievement.achievementType).toBe('Competency');
    expect(c.credentialSubject.achievement.id).toBe(
      `https://api.example.test/api/credentials/achievements/skill/${input.achievementKey}`,
    );
    expect(JSON.stringify(c)).not.toContain('Hana@Example.test');
    expect(c.credentialSubject).not.toHaveProperty('result');
    expect(c.evidence[0].id).toBe(
      'https://learn.example.test/verify/badge/AXM-AAAA-BBBB-CCCC-DDDD',
    );
  });

  it('records an exam score and who supervised it', () => {
    const c = buildBadgeCredential({
      ...input,
      kind: 'exam',
      scorePercent: 72.5,
      supervisedBy: 'Bole High School',
    });
    expect(c.credentialSubject.achievement.achievementType).toBe('Assessment');
    expect(
      (c.credentialSubject as { result?: { value: string }[] }).result?.[0]
        .value,
    ).toBe('72.5%');
    expect(JSON.stringify(c.evidence)).toContain(
      'supervised by Bole High School',
    );
    const unsup = buildBadgeCredential({
      ...input,
      kind: 'exam',
      scorePercent: 60,
    });
    expect(JSON.stringify(unsup.evidence)).toContain('unsupervised');
  });

  it('puts the credential at the top of the JWT payload, like certificates', () => {
    const c = buildBadgeCredential({ ...input, kind: 'skill' });
    const p = badgeJwtPayload(c);
    expect(p.jti).toBe(c.id);
    expect(p.iss).toBe(c.issuer.id);
    expect(p.nbf).toBe(
      Math.floor(new Date('2030-01-02T03:04:05Z').getTime() / 1000),
    );
    expect(p.credentialSubject).toEqual(c.credentialSubject);
  });

  it('checks profile handles', () => {
    expect(validHandle('hana-t')).toBe(true);
    expect(validHandle('ab')).toBe(false);
    expect(validHandle('-hana')).toBe(false);
    expect(validHandle('Hana')).toBe(false);
    expect(validHandle('admin')).toBe(false);
  });

  it('scores job matches by the share of skills mastered', () => {
    expect(jobMatch(['a', 'b', 'c', 'd'], new Set(['a', 'c']))).toBe(0.5);
    expect(jobMatch([], new Set(['a']))).toBe(0);
  });
});
