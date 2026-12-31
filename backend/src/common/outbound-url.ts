import { lookup } from 'dns/promises';
import { isIP } from 'net';

/**
 * Checks a URL before the server calls it (OWASP ASVS 5.0 V1.3, server-side request forgery).
 * URLs that come from outside parties, such as LTI service endpoints in a platform's id_token,
 * must be https and must not resolve to a private, loopback, link-local or reserved address.
 *
 * Outside production, OUTBOUND_ALLOW_PRIVATE=true lets tests and local LMS installs use
 * http://localhost.
 */
export class UnsafeUrlError extends Error {}

export async function assertSafeOutboundUrl(
  raw: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeUrlError('not a valid URL');
  }
  const relaxed =
    env.NODE_ENV !== 'production' && env.OUTBOUND_ALLOW_PRIVATE === 'true';
  if (url.protocol !== 'https:' && !(relaxed && url.protocol === 'http:')) {
    throw new UnsafeUrlError('must use https');
  }
  if (url.username || url.password) {
    throw new UnsafeUrlError('must not carry credentials');
  }
  if (relaxed) return url;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host)
    ? [host]
    : (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);
  if (addresses.length === 0 || addresses.some(isNonPublicAddress)) {
    throw new UnsafeUrlError('resolves to a non-public address');
  }
  return url;
}

export function isNonPublicAddress(address: string): boolean {
  const v = isIP(address);
  if (v === 4) return isNonPublicV4(address);
  if (v === 6) {
    const lower = address.toLowerCase();
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isNonPublicV4(mapped[1]);
    if (lower === '::' || lower === '::1') return true;
    const first = parseInt(lower.split(':')[0] || '0', 16);
    if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
    if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link local
    if ((first & 0xff00) === 0xff00) return true; // multicast
    if (lower.startsWith('2001:db8')) return true; // documentation
    if (lower.startsWith('64:ff9b:')) return true; // NAT64 can reach private v4
    return false;
  }
  return true;
}

function isNonPublicV4(address: string): boolean {
  const [a, b] = address.split('.').map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}
