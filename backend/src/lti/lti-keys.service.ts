import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { KeyObject, createPrivateKey, generateKeyPairSync } from 'crypto';
import { RsaPublicJwk, rsaPublicJwk, signRs256 } from '../common/jws';

/**
 * The tool's own RSA key, published at /lti/jwks. It signs Deep Linking responses and the client
 * assertions used to get AGS and NRPS access tokens.
 *
 * LTI_TOOL_PRIVATE_KEY holds it (PEM, "\n" escapes allowed). In production LTI stays switched off
 * until it is set; in development a temporary key is generated.
 */
@Injectable()
export class LtiKeysService {
  private readonly logger = new Logger(LtiKeysService.name);
  private readonly privateKey: KeyObject | null;
  readonly jwk: RsaPublicJwk | null;

  constructor(config: ConfigService) {
    const pem = config.get<string>('LTI_TOOL_PRIVATE_KEY');
    if (pem) {
      this.privateKey = createPrivateKey(pem.replace(/\\n/g, '\n'));
    } else if (config.get<string>('NODE_ENV') === 'production') {
      this.privateKey = null;
    } else {
      this.logger.warn(
        'LTI_TOOL_PRIVATE_KEY is not set: using a temporary LTI tool key.',
      );
      this.privateKey = generateKeyPairSync('rsa', {
        modulusLength: 2048,
      }).privateKey;
    }
    this.jwk = this.privateKey ? rsaPublicJwk(this.privateKey) : null;
  }

  get enabled(): boolean {
    return this.privateKey !== null;
  }

  assertEnabled(): void {
    if (!this.privateKey) {
      throw new ServiceUnavailableException({
        code: 'LTI_NOT_CONFIGURED',
        message: 'LTI is not set up on this server.',
      });
    }
  }

  sign(payload: object): string {
    this.assertEnabled();
    return signRs256(payload, this.privateKey as KeyObject, {
      kid: this.jwk!.kid,
    });
  }

  jwks(): { keys: RsaPublicJwk[] } {
    return { keys: this.jwk ? [this.jwk] : [] };
  }
}
