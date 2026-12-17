import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
} from 'crypto';

const VERSION = 'v1';

/**
 * Field-level encryption for sensitive values stored in the database (AES-256-GCM).
 * Each purpose gets its own key, derived from ENCRYPTION_KEY with HKDF-SHA256, so a key
 * for one kind of data can never decrypt another. Format: v1.<iv>.<tag>.<ciphertext>,
 * base64url. A keyed fingerprint lets us compare values without decrypting them.
 */
export class FieldCipher {
  private readonly encKey: Buffer;
  private readonly macKey: Buffer;

  constructor(masterKeyHex: string, purpose: string) {
    if (!/^[0-9a-fA-F]{64}$/.test(masterKeyHex)) {
      throw new Error('ENCRYPTION_KEY must be 64 hex characters (32 bytes)');
    }
    const master = Buffer.from(masterKeyHex, 'hex');
    const salt = Buffer.from('axumia-field-cipher', 'utf8');
    this.encKey = Buffer.from(
      hkdfSync('sha256', master, salt, `${purpose}:enc:${VERSION}`, 32),
    );
    this.macKey = Buffer.from(
      hkdfSync('sha256', master, salt, `${purpose}:mac:${VERSION}`, 32),
    );
  }

  encrypt(plaintext: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.encKey, iv);
    const body = Buffer.concat([
      cipher.update(plaintext, 'utf8'),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();
    return [
      VERSION,
      iv.toString('base64url'),
      tag.toString('base64url'),
      body.toString('base64url'),
    ].join('.');
  }

  decrypt(token: string): string {
    const [version, iv, tag, body] = token.split('.');
    if (version !== VERSION || !iv || !tag || body === undefined) {
      throw new Error('Unrecognised encrypted value');
    }
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.encKey,
      Buffer.from(iv, 'base64url'),
    );
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(body, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }

  fingerprint(value: string): string {
    return createHmac('sha256', this.macKey)
      .update(value, 'utf8')
      .digest('base64url');
  }
}

/** Development fallback so local runs work without a key; production must configure one. */
export const DEV_ONLY_ENCRYPTION_KEY = '0'.repeat(63) + '1';

export function resolveEncryptionKey(env: {
  NODE_ENV?: string;
  ENCRYPTION_KEY?: string;
}): string {
  if (env.ENCRYPTION_KEY && /^[0-9a-fA-F]{64}$/.test(env.ENCRYPTION_KEY))
    return env.ENCRYPTION_KEY;
  if (env.NODE_ENV === 'production') {
    throw new Error('ENCRYPTION_KEY is required in production');
  }
  return DEV_ONLY_ENCRYPTION_KEY;
}
