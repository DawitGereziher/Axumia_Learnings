import {
  KeyObject,
  createHash,
  createPublicKey,
  sign as cryptoSign,
  verify as cryptoVerify,
} from 'crypto';

/** Compact JWS helpers (RFC 7515) for RS256, shared by LTI and anything else that signs JWTs. */

export interface RsaPublicJwk {
  kty: 'RSA';
  n: string;
  e: string;
  alg: 'RS256';
  use: 'sig';
  kid: string;
}

export interface DecodedJws {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  signingInput: string;
  signature: Buffer;
}

const b64url = (input: Buffer | string) =>
  Buffer.from(input).toString('base64url');

/** Public JWK with an RFC 7638 thumbprint as its key id. */
export function rsaPublicJwk(key: KeyObject): RsaPublicJwk {
  const publicKey = key.type === 'private' ? createPublicKey(key) : key;
  const raw = publicKey.export({ format: 'jwk' }) as { n: string; e: string };
  const kid = createHash('sha256')
    .update(JSON.stringify({ e: raw.e, kty: 'RSA', n: raw.n }))
    .digest('base64url');
  return { kty: 'RSA', n: raw.n, e: raw.e, alg: 'RS256', use: 'sig', kid };
}

export function signRs256(
  payload: object,
  privateKey: KeyObject,
  header: Record<string, unknown> = {},
): string {
  const fullHeader = { typ: 'JWT', ...header, alg: 'RS256' };
  const input = `${b64url(JSON.stringify(fullHeader))}.${b64url(JSON.stringify(payload))}`;
  const signature = cryptoSign('sha256', Buffer.from(input), privateKey);
  return `${input}.${b64url(signature)}`;
}

/** Splits a compact JWS without checking it. Returns null when it is not one. */
export function decodeJws(jwt: string): DecodedJws | null {
  if (typeof jwt !== 'string' || jwt.length > 64 * 1024) return null;
  const parts = jwt.split('.');
  if (parts.length !== 3 || parts.some((p) => !/^[A-Za-z0-9_-]*$/.test(p)))
    return null;
  try {
    const header = JSON.parse(
      Buffer.from(parts[0], 'base64url').toString('utf8'),
    ) as unknown;
    const payload = JSON.parse(
      Buffer.from(parts[1], 'base64url').toString('utf8'),
    ) as unknown;
    if (!isObject(header) || !isObject(payload)) return null;
    return {
      header,
      payload,
      signingInput: `${parts[0]}.${parts[1]}`,
      signature: Buffer.from(parts[2], 'base64url'),
    };
  } catch {
    return null;
  }
}

export function verifyRs256(
  decoded: DecodedJws,
  publicKey: KeyObject,
): boolean {
  if (decoded.header.alg !== 'RS256') return false;
  try {
    return cryptoVerify(
      'sha256',
      Buffer.from(decoded.signingInput),
      publicKey,
      decoded.signature,
    );
  } catch {
    return false;
  }
}

/** A public key from an RSA JWK, or null when the JWK is unusable for RS256 signatures. */
export function publicKeyFromJwk(
  jwk: Record<string, unknown>,
): KeyObject | null {
  if (
    jwk.kty !== 'RSA' ||
    typeof jwk.n !== 'string' ||
    typeof jwk.e !== 'string'
  )
    return null;
  if (jwk.use !== undefined && jwk.use !== 'sig') return null;
  if (jwk.alg !== undefined && jwk.alg !== 'RS256') return null;
  try {
    const key = createPublicKey({
      key: { kty: 'RSA', n: jwk.n, e: jwk.e },
      format: 'jwk',
    });
    const bits = key.asymmetricKeyDetails?.modulusLength ?? 0;
    return bits >= 2048 ? key : null;
  } catch {
    return null;
  }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
