import { BadRequestException } from '@nestjs/common';
import { PayoutMethod } from '../../common/enums';

export interface NormalisedDestination {
  method: PayoutMethod;
  /** Canonical form that is encrypted and fingerprinted. */
  value: string;
  masked: string;
}

const METHODS = Object.values(PayoutMethod) as string[];

/** Ethiopian mobile number → +2519XXXXXXXX / +2517XXXXXXXX, or null. */
export function normaliseEthiopianMobile(input: string): string | null {
  const digits = input.replace(/[\s\-().]/g, '');
  const match = /^(?:\+?251|0)?([79]\d{8})$/.exec(digits);
  return match ? `+251${match[1]}` : null;
}

function lastDigits(value: string, count = 4): string {
  const digits = value.replace(/\D/g, '');
  return digits.slice(-count);
}

/**
 * Validate and normalise where a payout goes. Telebirr and CBE Birr take an Ethiopian
 * mobile number; a bank transfer needs a bank name and an account number of 8–20 digits.
 */
export function normaliseDestination(
  method: string,
  details: string,
): NormalisedDestination {
  const chosen = (method || '').trim().toLowerCase();
  if (!METHODS.includes(chosen)) {
    throw new BadRequestException(
      `Payout method must be one of: ${METHODS.join(', ')}`,
    );
  }
  const text = (details || '').trim();
  if (!text || text.length > 200) {
    throw new BadRequestException('Enter where the payout should go');
  }

  if (chosen === PayoutMethod.TELEBIRR || chosen === PayoutMethod.CBE_BIRR) {
    const phone = normaliseEthiopianMobile(text);
    if (!phone) {
      throw new BadRequestException(
        'Enter an Ethiopian mobile number, for example 0912345678',
      );
    }
    const label = chosen === PayoutMethod.TELEBIRR ? 'Telebirr' : 'CBE Birr';
    return {
      method: chosen as PayoutMethod,
      value: phone,
      masked: `${label} ••••${lastDigits(phone)}`,
    };
  }

  const account =
    /(\d[\d\s-]{6,}\d)/.exec(text)?.[1]?.replace(/[\s-]/g, '') ?? '';
  const bank = text
    .replace(/(\d[\d\s-]{6,}\d)/, ' ')
    .replace(/[^\p{L}\s&.]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (account.length < 8 || account.length > 20) {
    throw new BadRequestException(
      'Enter the bank account number (8 to 20 digits) and the bank name',
    );
  }
  if (bank.length < 2) {
    throw new BadRequestException(
      'Enter the bank name with the account number',
    );
  }
  return {
    method: PayoutMethod.BANK_TRANSFER,
    value: `${bank} ${account}`,
    masked: `${bank} ••••${lastDigits(account)}`,
  };
}
