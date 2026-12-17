/**
 * Builds Open Badges 3.0 credentials (1EdTech OB 3.0 on the W3C VC Data Model 2.0).
 * Pure, so the shape is tested without a database or a key.
 */
import { createHash, randomBytes } from 'crypto';

export const OB_CONTEXT = [
  'https://www.w3.org/ns/credentials/v2',
  'https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json',
];

export interface CredentialInput {
  credentialId: string;
  certificateNumber: string;
  issuedAt: Date;
  apiBaseUrl: string;
  webBaseUrl: string;
  issuerName: string;
  recipientName: string;
  recipientEmail: string;
  courseId: string;
  courseTitle: string;
  courseDescription: string | null;
  courseVersion: number | null;
  instructorName: string;
  /** Salt for the hashed email; random when not given. */
  salt?: string;
}

/** OB 3.0 IdentityObject: the email is not published, only a salted SHA-256 of it. */
export function hashedEmailIdentity(email: string, salt: string) {
  return {
    type: 'IdentityObject',
    identityHash: `sha256$${createHash('sha256')
      .update(email.trim().toLowerCase() + salt)
      .digest('hex')}`,
    identityType: 'emailAddress',
    hashed: true,
    salt,
  };
}

export function issuerProfile(
  apiBaseUrl: string,
  webBaseUrl: string,
  name: string,
) {
  return {
    '@context': OB_CONTEXT,
    id: `${apiBaseUrl}/api/credentials/issuer`,
    type: ['Profile'],
    name,
    url: webBaseUrl,
  };
}

export function buildOpenBadgeCredential(input: CredentialInput) {
  const issuer = issuerProfile(
    input.apiBaseUrl,
    input.webBaseUrl,
    input.issuerName,
  );
  const salt = input.salt ?? randomBytes(8).toString('hex');
  const validFrom = input.issuedAt.toISOString().replace(/\.\d{3}Z$/, 'Z');
  const credential = {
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
    name: `Certificate of Completion: ${input.courseTitle}`,
    credentialSubject: {
      type: ['AchievementSubject'],
      name: input.recipientName,
      identifier: [hashedEmailIdentity(input.recipientEmail, salt)],
      achievement: {
        id: `${input.apiBaseUrl}/api/credentials/achievements/${input.courseId}`,
        type: ['Achievement'],
        achievementType: 'Course',
        name: input.courseTitle,
        description:
          input.courseDescription?.slice(0, 1000) ||
          `Completion of the course "${input.courseTitle}" on ${input.issuerName}.`,
        criteria: {
          narrative:
            'Completed every required lesson of the course version the learner enrolled on, met the watch-time requirement for video lessons, and passed every gating quiz.',
        },
        creator: { id: issuer.id, type: ['Profile'], name: input.issuerName },
        ...(input.courseVersion
          ? { version: String(input.courseVersion) }
          : {}),
      },
    },
    evidence: [
      {
        id: `${input.webBaseUrl}/verify/certificate/${input.certificateNumber}`,
        type: ['Evidence'],
        name: `Certificate ${input.certificateNumber}`,
        narrative: `Taught by ${input.instructorName}. Verify at the address above.`,
      },
    ],
  };
  return credential;
}

/** VC-JWT payload: the credential plus the registered claims OB 3.0 duplicates. */
export function credentialJwtPayload(
  credential: ReturnType<typeof buildOpenBadgeCredential>,
) {
  const nbf = Math.floor(new Date(credential.validFrom).getTime() / 1000);
  return {
    ...credential,
    iss: credential.issuer.id,
    jti: credential.id,
    sub: credential.credentialSubject.identifier[0].identityHash,
    nbf,
    iat: nbf,
  };
}
