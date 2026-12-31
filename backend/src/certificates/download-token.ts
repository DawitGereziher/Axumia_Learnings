import { createHmac, timingSafeEqual } from 'crypto';

/**
 * A short-lived token that lets a signed-in owner open their certificate PDF in a browser
 * or another app, which can't send the app's sign-in header. The token names the owner, the
 * certificate and an expiry, signed with HMAC-SHA256 under a key derived from the server secret.
 */
export const CERTIFICATE_LINK_TTL_MS = 5 * 60 * 1000;

function key(secret: string): Buffer {
  if (!secret) throw new Error('A server secret is required');
  return createHmac('sha256', secret)
    .update('axumia:certificate-download:v1')
    .digest();
}

function mac(secret: string, body: string): Buffer {
  return createHmac('sha256', key(secret)).update(body).digest();
}

export function signCertificateLink(
  secret: string,
  userId: string,
  number: string,
  now: number = Date.now(),
): string {
  const body = Buffer.from(
    JSON.stringify({ u: userId, c: number, e: now + CERTIFICATE_LINK_TTL_MS }),
  ).toString('base64url');
  return `${body}.${mac(secret, body).toString('base64url')}`;
}

/** The owner's user id, or null when the token is malformed, forged, expired or for another certificate. */
export function verifyCertificateLink(
  secret: string,
  token: string,
  number: string,
  now: number = Date.now(),
): string | null {
  const [body, sig, extra] = (token ?? '').split('.');
  if (!body || !sig || extra !== undefined) return null;
  const expected = mac(secret, body);
  const given = Buffer.from(sig, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected))
    return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      u?: unknown;
      c?: unknown;
      e?: unknown;
    };
    if (typeof p.u !== 'string' || p.c !== number) return null;
    if (typeof p.e !== 'number' || p.e < now) return null;
    return p.u;
  } catch {
    return null;
  }
}
