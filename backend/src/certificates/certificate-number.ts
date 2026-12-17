import { randomBytes } from 'crypto';

/** Crockford base32: no I, L, O or U, so numbers read aloud or typed are unambiguous. */
export const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * `AXM-XXXX-XXXX-XXXX-XXXX`: 80 random bits (16 base32 characters). Not derived from time or a
 * counter, so certificates cannot be guessed or listed by walking numbers (phase 4, L-04).
 */
export function generateCertificateNumber(random = randomBytes): string {
  const bytes = random(10);
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += CROCKFORD[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return `AXM-${out.match(/.{4}/g)!.join('-')}`;
}

/** Accepts what people type: any case, spaces, and the look-alike letters Crockford maps. */
export function normaliseCertificateNumber(input: string): string {
  const raw = input.trim().toUpperCase();
  if (!/^AXM-[0-9A-Z-]{4,40}$/.test(raw)) return raw;
  const [, ...rest] = raw.split('-');
  // Old numbers (AXM-<base36 time>-<4 digits>) are kept as they are
  if (rest.length !== 4 || rest.some((p) => p.length !== 4)) return raw;
  const mapped = rest.join('').replace(/[IL]/g, '1').replace(/O/g, '0');
  return `AXM-${mapped.match(/.{4}/g)!.join('-')}`;
}
