import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  KeyObject,
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign as cryptoSign,
  verify as cryptoVerify,
} from 'crypto';

export interface RsaPublicJwk {
  kty: 'RSA';
  n: string;
  e: string;
  alg: 'RS256';
  use: 'sig';
  kid: string;
}

const b64url = (input: Buffer | string) =>
  Buffer.from(input).toString('base64url');

/**
 * Signs certificates as VC-JWTs (RFC 7515, RS256) for Open Badges 3.0 (phase 4, L-04).
 *
 * The key comes from CREDENTIAL_SIGNING_KEY (RSA private key in PEM; "\n" escapes allowed).
 * Production refuses to start without it (see env.validation). In development a temporary key
 * is generated, so credentials issued locally stop verifying after a restart.
 */
@Injectable()
export class CredentialSignerService {
  private readonly logger = new Logger(CredentialSignerService.name);
  private readonly privateKey: KeyObject;
  private readonly publicKey: KeyObject;
  readonly jwk: RsaPublicJwk;

  constructor(config: ConfigService) {
    const pem = config.get<string>('CREDENTIAL_SIGNING_KEY');
    if (pem) {
      this.privateKey = createPrivateKey(pem.replace(/\\n/g, '\n'));
    } else {
      if (config.get<string>('NODE_ENV') === 'production') {
        throw new Error('CREDENTIAL_SIGNING_KEY is required in production');
      }
      this.logger.warn(
        'CREDENTIAL_SIGNING_KEY is not set: using a temporary key. Certificates issued now will not verify after a restart.',
      );
      this.privateKey = generateKeyPairSync('rsa', {
        modulusLength: 2048,
      }).privateKey;
    }
    if (this.privateKey.asymmetricKeyType !== 'rsa') {
      throw new Error('CREDENTIAL_SIGNING_KEY must be an RSA private key');
    }
    this.publicKey = createPublicKey(this.privateKey);
    const raw = this.publicKey.export({ format: 'jwk' }) as {
      n: string;
      e: string;
    };
    // RFC 7638 thumbprint: required members in lexicographic order, no spaces
    const kid = createHash('sha256')
      .update(JSON.stringify({ e: raw.e, kty: 'RSA', n: raw.n }))
      .digest('base64url');
    this.jwk = {
      kty: 'RSA',
      n: raw.n,
      e: raw.e,
      alg: 'RS256',
      use: 'sig',
      kid,
    };
  }

  get keyId(): string {
    return this.jwk.kid;
  }

  /** Compact JWS with RS256. The public key travels in the header, as OB 3.0 shows. */
  sign(payload: object): string {
    const header = {
      alg: 'RS256',
      typ: 'JWT',
      kid: this.jwk.kid,
      jwk: { kty: 'RSA', n: this.jwk.n, e: this.jwk.e },
    };
    const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
    const signature = cryptoSign('sha256', Buffer.from(input), this.privateKey);
    return `${input}.${b64url(signature)}`;
  }

  /** Checks a JWS made by this key; returns its payload or null. */
  verify(jwt: string): Record<string, unknown> | null {
    const parts = jwt.split('.');
    if (parts.length !== 3) return null;
    try {
      const header = JSON.parse(
        Buffer.from(parts[0], 'base64url').toString('utf8'),
      ) as {
        alg?: string;
        kid?: string;
      };
      if (header.alg !== 'RS256' || header.kid !== this.jwk.kid) return null;
      const ok = cryptoVerify(
        'sha256',
        Buffer.from(`${parts[0]}.${parts[1]}`),
        this.publicKey,
        Buffer.from(parts[2], 'base64url'),
      );
      return ok
        ? (JSON.parse(
            Buffer.from(parts[1], 'base64url').toString('utf8'),
          ) as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
}
