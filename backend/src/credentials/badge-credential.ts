/**
 * Open Badges 3.0 credentials for skills and mock exams (phase F, docs/CREDENTIALS.md), signed
 * with the same key as course certificates, so one issuer and one key list verify everything.
 */
import { randomBytes } from 'crypto';
import {
  hashedEmailIdentity,
  issuerProfile,
  OB_CONTEXT,
} from '../certificates/open-badge';

export interface BadgeInput {
  credentialId: string;
  number: string;
  kind: 'skill' | 'exam';
  issuedAt: Date;
  apiBaseUrl: string;
  webBaseUrl: string;
  issuerName: string;
  recipientName: string;
  recipientEmail: string;
  /** Skill or blueprint id */
  achievementKey: string;
  title: string;
  description: string;
  criteria: string;
  scorePercent?: number | null;
  supervisedBy?: string | null;
  salt?: string;
}

export function buildBadgeCredential(input: BadgeInput) {
  const issuer = issuerProfile(
    input.apiBaseUrl,
    input.webBaseUrl,
    input.issuerName,
  );
  const salt = input.salt ?? randomBytes(8).toString('hex');
  const validFrom = input.issuedAt.toISOString().replace(/\.\d{3}Z$/, 'Z');
  const verify = `${input.webBaseUrl}/verify/badge/${input.number}`;
  const evidence: Record<string, unknown>[] = [
    {
      id: verify,
      type: ['Evidence'],
      name: `Badge ${input.number}`,
      narrative: 'Verify at the address above.',
    },
  ];
  if (input.kind === 'exam' && typeof input.scorePercent === 'number') {
    evidence.push({
      type: ['Evidence'],
      name: 'Mock exam result',
      narrative: input.supervisedBy
        ? `Scored ${input.scorePercent}% in a sitting supervised by ${input.supervisedBy}.`
        : `Scored ${input.scorePercent}% in an unsupervised online sitting.`,
    });
  }
  return {
    '@context': OB_CONTEXT,
    id: `urn:uuid:${input.credentialId}`,
    type: ['VerifiableCredential', 'OpenBadgeCredential'],
    issuer: {
      id: issuer.id,
      type: issuer.type,
      name: issuer.name,
      url: issuer.url,
    },
    validFrom,
    name: input.title,
    credentialSubject: {
      type: ['AchievementSubject'],
      name: input.recipientName,
      identifier: [hashedEmailIdentity(input.recipientEmail, salt)],
      ...(input.kind === 'exam' && typeof input.scorePercent === 'number'
        ? { result: [{ type: ['Result'], value: `${input.scorePercent}%` }] }
        : {}),
      achievement: {
        id: `${input.apiBaseUrl}/api/credentials/achievements/${input.kind}/${input.achievementKey}`,
        type: ['Achievement'],
        achievementType: input.kind === 'skill' ? 'Competency' : 'Assessment',
        name: input.title,
        description: input.description.slice(0, 1000),
        criteria: { narrative: input.criteria },
        creator: { id: issuer.id, type: ['Profile'], name: input.issuerName },
      },
    },
    evidence,
  };
}

export function badgeJwtPayload(
  credential: ReturnType<typeof buildBadgeCredential>,
) {
  const nbf = Math.floor(new Date(credential.validFrom).getTime() / 1000);
  // Same shape as course certificates: the credential is the payload (VC-JWT, VCDM 2.0)
  return {
    ...credential,
    iss: credential.issuer.id,
    jti: credential.id,
    sub: credential.credentialSubject.identifier[0].identityHash,
    nbf,
    iat: nbf,
  };
}

/** Profile handles: lower case letters, digits and hyphens, 3–40 long, not starting with a hyphen. */
export function validHandle(handle: string): boolean {
  return /^[a-z0-9][a-z0-9-]{2,39}$/.test(handle) && !RESERVED.has(handle);
}

const RESERVED = new Set([
  'admin',
  'api',
  'axumia',
  'me',
  'new',
  'settings',
  'support',
  'help',
  'login',
  'staff',
]);

/** How much of a job's skill list a learner has mastered, 0–1. */
export function jobMatch(jobSkills: string[], mastered: Set<string>): number {
  if (jobSkills.length === 0) return 0;
  return jobSkills.filter((s) => mastered.has(s)).length / jobSkills.length;
}
