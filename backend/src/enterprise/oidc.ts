import { createHash, randomBytes, type JsonWebKey } from 'crypto';
import { decodeJws, publicKeyFromJwk, verifyRs256 } from '../common/jws';

/** Fetch function, so tests can stand in for the identity provider. */
export type FetchLike = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface Discovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
}

export const sha256 = (v: string) =>
  createHash('sha256').update(v).digest('hex');
export const randomToken = (bytes = 32) =>
  randomBytes(bytes).toString('base64url');
export const pkceChallenge = (verifier: string) =>
  createHash('sha256').update(verifier).digest('base64url');

/** Only https issuers, except localhost while developing. */
export function validIssuer(issuer: string, production: boolean): boolean {
  let u: URL;
  try {
    u = new URL(issuer);
  } catch {
    return false;
  }
  if (u.search || u.hash || u.username || u.password) return false;
  if (u.protocol === 'https:') return true;
  return (
    !production &&
    u.protocol === 'http:' &&
    ['localhost', '127.0.0.1'].includes(u.hostname)
  );
}

export function normaliseDomain(d: string): string | null {
  const v = d.trim().toLowerCase().replace(/^@/, '');
  return /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(
    v,
  )
    ? v
    : null;
}

export function domainOf(email: string): string | null {
  const at = email.lastIndexOf('@');
  return at > 0
    ? email
        .slice(at + 1)
        .trim()
        .toLowerCase()
    : null;
}

export async function discover(
  issuer: string,
  fetchFn: FetchLike,
): Promise<Discovery> {
  const base = issuer.replace(/\/+$/, '');
  const res = await fetchFn(`${base}/.well-known/openid-configuration`);
  if (!res.ok) throw new Error(`discovery failed (${res.status})`);
  const d = (await res.json()) as Partial<Discovery>;
  if (
    typeof d.issuer !== 'string' ||
    d.issuer.replace(/\/+$/, '') !== base ||
    typeof d.authorization_endpoint !== 'string' ||
    typeof d.token_endpoint !== 'string' ||
    typeof d.jwks_uri !== 'string'
  ) {
    throw new Error('discovery document is incomplete or names another issuer');
  }
  return d as Discovery;
}

export function authorizationUrl(
  d: Discovery,
  p: {
    clientId: string;
    redirectUri: string;
    state: string;
    nonce: string;
    verifier: string;
    loginHint?: string;
  },
): string {
  const u = new URL(d.authorization_endpoint);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('client_id', p.clientId);
  u.searchParams.set('redirect_uri', p.redirectUri);
  u.searchParams.set('scope', 'openid email profile');
  u.searchParams.set('state', p.state);
  u.searchParams.set('nonce', p.nonce);
  u.searchParams.set('code_challenge', pkceChallenge(p.verifier));
  u.searchParams.set('code_challenge_method', 'S256');
  if (p.loginHint) u.searchParams.set('login_hint', p.loginHint);
  return u.toString();
}

export interface IdClaims {
  sub: string;
  email: string | null;
  emailVerified: boolean;
  givenName: string | null;
  familyName: string | null;
}

/** Checks the ID token's RS256 signature against the provider's keys, and its issuer, audience, times and nonce. */
export function verifyIdToken(
  idToken: string,
  keys: JsonWebKey[],
  expect: { issuer: string; audience: string; nonce: string },
  nowSec = Math.floor(Date.now() / 1000),
): IdClaims {
  const d = decodeJws(idToken);
  if (!d) throw new Error('id_token is not a JWT');
  if (d.header.alg !== 'RS256')
    throw new Error('id_token algorithm not allowed');
  const kid = typeof d.header.kid === 'string' ? d.header.kid : undefined;
  const candidates = keys.filter(
    (k) => !kid || (k as Record<string, unknown>).kid === kid,
  );
  const ok = candidates.some((k) => {
    const key = publicKeyFromJwk(k as Record<string, unknown>);
    return key ? verifyRs256(d, key) : false;
  });
  if (!ok) throw new Error('id_token signature does not check out');
  const p = d.payload;
  const iss = typeof p.iss === 'string' ? p.iss.replace(/\/+$/, '') : '';
  if (iss !== expect.issuer.replace(/\/+$/, ''))
    throw new Error('id_token issuer does not match');
  const aud = Array.isArray(p.aud) ? p.aud : [p.aud];
  if (!aud.includes(expect.audience))
    throw new Error('id_token audience does not match');
  if (Array.isArray(p.aud) && p.aud.length > 1 && p.azp !== expect.audience) {
    throw new Error('id_token azp does not match');
  }
  const skew = 60;
  if (typeof p.exp !== 'number' || p.exp + skew < nowSec)
    throw new Error('id_token expired');
  if (typeof p.nbf === 'number' && p.nbf - skew > nowSec)
    throw new Error('id_token not valid yet');
  if (typeof p.iat === 'number' && p.iat - skew > nowSec)
    throw new Error('id_token issued in the future');
  if (p.nonce !== expect.nonce) throw new Error('nonce does not match');
  if (typeof p.sub !== 'string' || !p.sub)
    throw new Error('id_token has no subject');
  const email =
    typeof p.email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)
      ? p.email.trim().toLowerCase()
      : null;
  const ev = p.email_verified;
  return {
    sub: p.sub,
    email,
    emailVerified: ev === true || ev === 'true',
    givenName:
      typeof p.given_name === 'string' ? p.given_name.slice(0, 100) : null,
    familyName:
      typeof p.family_name === 'string' ? p.family_name.slice(0, 100) : null,
  };
}
