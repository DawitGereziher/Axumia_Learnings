import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

/**
 * OAuth `state` for linking an instructor's Zoom or Google account (X-01).
 *
 * The state is `<payload>.<signature>`, both base64url. The payload names the instructor, the
 * platform, an expiry and a random nonce; the signature is HMAC-SHA256 over the payload with a
 * key derived from a server secret. The callback accepts it only when the signature matches
 * (compared with timingSafeEqual), the platform is the callback's own and it has not expired,
 * so nobody can make a callback link that attaches their account to someone else.
 */
export type OAuthPlatform = 'zoom' | 'google';

export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

interface StatePayload {
  /** instructor (user) id */
  i: string;
  /** platform */
  p: OAuthPlatform;
  /** expiry, ms since the epoch */
  e: number;
  /** random nonce */
  n: string;
}

export class InvalidOAuthStateError extends Error {
  constructor(
    readonly reason: 'malformed' | 'signature' | 'platform' | 'expired',
  ) {
    super(`Invalid OAuth state (${reason})`);
  }
}

/** A key used only for OAuth state, so the server secret itself never signs anything else here. */
function stateKey(secret: string): Buffer {
  if (!secret)
    throw new Error('A server secret is required to sign OAuth state');
  return createHmac('sha256', secret).update('axumia:oauth-state:v1').digest();
}

function sign(secret: string, payload: string): Buffer {
  return createHmac('sha256', stateKey(secret)).update(payload).digest();
}

export function signOAuthState(
  secret: string,
  instructorId: string,
  platform: OAuthPlatform,
  now: number = Date.now(),
  ttlMs: number = OAUTH_STATE_TTL_MS,
): string {
  const payload: StatePayload = {
    i: instructorId,
    p: platform,
    e: now + ttlMs,
    n: randomBytes(12).toString('base64url'),
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${sign(secret, body).toString('base64url')}`;
}

/** Returns the instructor id, or throws InvalidOAuthStateError. */
export function verifyOAuthState(
  secret: string,
  state: string | undefined | null,
  platform: OAuthPlatform,
  now: number = Date.now(),
): string {
  if (typeof state !== 'string' || state.length > 1024) {
    throw new InvalidOAuthStateError('malformed');
  }
  const parts = state.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new InvalidOAuthStateError('malformed');
  }
  const [body, mac] = parts;
  const expected = sign(secret, body);
  const given = Buffer.from(mac, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    throw new InvalidOAuthStateError('signature');
  }
  let payload: Partial<StatePayload>;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    throw new InvalidOAuthStateError('malformed');
  }
  if (
    !payload ||
    typeof payload.i !== 'string' ||
    !payload.i ||
    typeof payload.e !== 'number'
  ) {
    throw new InvalidOAuthStateError('malformed');
  }
  if (payload.p !== platform) throw new InvalidOAuthStateError('platform');
  if (payload.e <= now) throw new InvalidOAuthStateError('expired');
  return payload.i;
}
