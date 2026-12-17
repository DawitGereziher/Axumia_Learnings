import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FINANCE_DEFAULTS, FinanceSettingName } from './finance.constants';

export interface SellerDetails {
  legal_name: string;
  tin: string | null;
  address: string | null;
  vat_rate_percent: number;
}

/** Typed access to finance settings, with the defaults documented in docs/phases/PHASE_3.md. */
@Injectable()
export class FinanceSettings {
  constructor(private readonly config: ConfigService) {}

  number(name: FinanceSettingName): number {
    const raw = this.config.get<string>(name);
    if (raw === undefined || raw === null || String(raw).trim() === '') {
      return FINANCE_DEFAULTS[name];
    }
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0
      ? value
      : FINANCE_DEFAULTS[name];
  }

  get commissionPercent(): number {
    const raw = Number(
      this.config.get<string>('PLATFORM_COMMISSION_PERCENT') ?? 15,
    );
    return Number.isFinite(raw) && raw >= 0 && raw <= 100 ? raw : 15;
  }

  get seller(): SellerDetails {
    const vat = Number(this.config.get<string>('SELLER_VAT_RATE_PERCENT') ?? 0);
    return {
      legal_name:
        this.config.get<string>('SELLER_LEGAL_NAME') || 'Axumia Learnings',
      tin: this.config.get<string>('SELLER_TIN') || null,
      address: this.config.get<string>('SELLER_ADDRESS') || null,
      vat_rate_percent: Number.isFinite(vat) && vat > 0 && vat < 100 ? vat : 0,
    };
  }
}
