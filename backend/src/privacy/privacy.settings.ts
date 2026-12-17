import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DEFAULT_LEGAL_VERSION,
  PRIVACY_DEFAULTS,
  PrivacySettingName,
} from './privacy.constants';
import { frontendUrl } from '../config/frontend-url';

/** Typed access to privacy settings, with the defaults in docs/phases/PHASE_7.md. */
@Injectable()
export class PrivacySettings {
  constructor(private readonly config: ConfigService) {}

  number(name: PrivacySettingName): number {
    const raw = this.config.get<string>(name);
    if (raw === undefined || raw === null || String(raw).trim() === '') {
      return PRIVACY_DEFAULTS[name];
    }
    const value = Number(raw);
    return Number.isInteger(value) && value >= 0
      ? value
      : PRIVACY_DEFAULTS[name];
  }

  get ageLimits() {
    return {
      minAge: this.number('PRIVACY_MIN_AGE'),
      consentAge: this.number('PRIVACY_CONSENT_AGE'),
    };
  }

  get termsVersion(): string {
    return (
      this.config.get<string>('LEGAL_TERMS_VERSION') || DEFAULT_LEGAL_VERSION
    );
  }

  get privacyVersion(): string {
    return (
      this.config.get<string>('LEGAL_PRIVACY_VERSION') || DEFAULT_LEGAL_VERSION
    );
  }

  get frontendUrl(): string {
    return frontendUrl(this.config.get<string>('FRONTEND_URL'));
  }
}
