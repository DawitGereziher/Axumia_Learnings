import { createHmac } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { BadRequestException } from '@nestjs/common';
import {
  fromMinor,
  minorToNumber,
  mulDivRound,
  percentOf,
  splitProportionally,
  toMinor,
} from './money';
import { interpretChapaVerification } from './gateway/chapa-verification';
import { ChapaService } from './gateway/chapa.service';
import {
  normaliseDestination,
  normaliseEthiopianMobile,
} from './payouts/payout-destination';
import { couponDiscount, normaliseCouponCode } from './coupons/coupons.service';
import {
  businessYear,
  formatDocumentNumber,
  inclusiveTax,
} from './receipts/receipts.service';
import {
  FieldCipher,
  resolveEncryptionKey,
} from '../common/crypto/field-cipher';

describe('money', () => {
  it('converts decimals to minor units with half-up rounding', () => {
    expect(toMinor('1234.5')).toBe(123450n);
    expect(toMinor('0.005')).toBe(1n);
    expect(toMinor('0.004')).toBe(0n);
    expect(toMinor('1.999')).toBe(200n);
    expect(toMinor(99.99)).toBe(9999n);
    expect(toMinor(0.1 + 0.2)).toBe(30n); // no floating-point drift
    expect(toMinor(5n)).toBe(500n);
    expect(toMinor('-12.34')).toBe(-1234n);
    expect(() => toMinor('12,50')).toThrow(RangeError);
    expect(() => toMinor(Number.NaN)).toThrow(RangeError);
  });

  it('formats minor units back to two decimals', () => {
    expect(fromMinor(123450n)).toBe('1234.50');
    expect(fromMinor(5n)).toBe('0.05');
    expect(fromMinor(-1234n)).toBe('-12.34');
    expect(minorToNumber(9999n)).toBe(99.99);
  });

  it('rounds products half up and refuses negatives', () => {
    expect(mulDivRound(10n, 1n, 4n)).toBe(3n); // 2.5 → 3
    expect(mulDivRound(10n, 1n, 3n)).toBe(3n); // 3.33 → 3
    expect(() => mulDivRound(-1n, 1n, 2n)).toThrow(RangeError);
    expect(() => mulDivRound(1n, 1n, 0n)).toThrow(RangeError);
  });

  it('takes a percentage, including fractional percentages', () => {
    expect(percentOf(100_00n, 15)).toBe(15_00n);
    expect(percentOf(333n, 15)).toBe(50n); // 49.95 → 50
    expect(percentOf(100_00n, '2.5')).toBe(2_50n);
  });

  it('splits partial refunds so the totals always return the exact original fee', () => {
    const gross = 1000n;
    const fee = 150n;
    let refunded = 0n;
    let feeBack = 0n;
    for (const part of [333n, 333n, 334n]) {
      const split = splitProportionally({
        gross,
        fee,
        part,
        alreadyRefunded: refunded,
        alreadyFee: feeBack,
      });
      expect(split.fee + split.instructor).toBe(part);
      refunded += part;
      feeBack += split.fee;
    }
    expect(refunded).toBe(gross);
    expect(feeBack).toBe(fee);
    expect(() =>
      splitProportionally({
        gross,
        fee,
        part: 1n,
        alreadyRefunded: gross,
        alreadyFee: fee,
      }),
    ).toThrow(RangeError);
  });
});

describe('interpretChapaVerification', () => {
  const expected = { txRef: 'c123', amount: '500.00', currency: 'ETB' };
  const ok = (data: Record<string, unknown>) => ({ status: 'success', data });

  it('accepts an exact payment and reports the gateway reference', () => {
    const v = interpretChapaVerification(
      ok({
        status: 'success',
        tx_ref: 'c123',
        currency: 'ETB',
        amount: 500,
        reference: 'APabc',
      }),
      expected,
    );
    expect(v).toEqual({
      outcome: 'success',
      paidMinor: 50000n,
      overpaidMinor: 0n,
      reference: 'APabc',
    });
  });

  it('accepts an overpayment but reports it', () => {
    const v = interpretChapaVerification(
      ok({ status: 'success', tx_ref: 'c123', currency: 'etb', amount: '510' }),
      expected,
    );
    expect(v.outcome).toBe('success');
    if (v.outcome === 'success') expect(v.overpaidMinor).toBe(1000n);
  });

  it('rejects underpayment, another currency and another reference', () => {
    expect(
      interpretChapaVerification(
        ok({
          status: 'success',
          tx_ref: 'c123',
          currency: 'ETB',
          amount: 499.99,
        }),
        expected,
      ).outcome,
    ).toBe('mismatch');
    expect(
      interpretChapaVerification(
        ok({ status: 'success', tx_ref: 'c123', currency: 'USD', amount: 500 }),
        expected,
      ).outcome,
    ).toBe('mismatch');
    expect(
      interpretChapaVerification(
        ok({
          status: 'success',
          tx_ref: 'other',
          currency: 'ETB',
          amount: 500,
        }),
        expected,
      ).outcome,
    ).toBe('mismatch');
    expect(
      interpretChapaVerification(
        ok({ status: 'success', tx_ref: 'c123', currency: 'ETB' }),
        expected,
      ).outcome,
    ).toBe('mismatch');
  });

  it('maps failed and unknown statuses', () => {
    expect(
      interpretChapaVerification(ok({ status: 'failed' }), expected).outcome,
    ).toBe('failed');
    expect(
      interpretChapaVerification(ok({ status: 'pending' }), expected).outcome,
    ).toBe('pending');
    expect(interpretChapaVerification(null, expected).outcome).toBe('pending');
  });
});

describe('ChapaService.verifyWebhookSignature', () => {
  const service = (env: Record<string, string>) =>
    new ChapaService(new ConfigService(env) as ConfigService);
  const body = '{"tx_ref":"c123","status":"success"}';
  const sign = (secret: string, payload: string) =>
    createHmac('sha256', secret).update(payload).digest('hex');

  it('accepts only an HMAC of the exact body', () => {
    const chapa = service({
      CHAPA_WEBHOOK_SECRET: 'whsec-real-value',
      NODE_ENV: 'production',
    });
    expect(
      chapa.verifyWebhookSignature(body, sign('whsec-real-value', body)),
    ).toBe(true);
    expect(
      chapa.verifyWebhookSignature(
        Buffer.from(body),
        sign('whsec-real-value', body).toUpperCase(),
      ),
    ).toBe(true);
    expect(
      chapa.verifyWebhookSignature(body + ' ', sign('whsec-real-value', body)),
    ).toBe(false);
    expect(chapa.verifyWebhookSignature(body, '')).toBe(false);
  });

  it('no longer accepts the constant HMAC of the secret itself', () => {
    const chapa = service({
      CHAPA_WEBHOOK_SECRET: 'whsec-real-value',
      NODE_ENV: 'production',
    });
    expect(
      chapa.verifyWebhookSignature(
        body,
        sign('whsec-real-value', 'whsec-real-value'),
      ),
    ).toBe(false);
  });

  it('never uses the development shortcut in production', () => {
    const chapa = service({
      CHAPA_WEBHOOK_SECRET: 'mock-secret',
      NODE_ENV: 'production',
    });
    expect(chapa.verifyWebhookSignature(body, 'anything')).toBe(false);
  });
});

describe('payout destinations', () => {
  it('normalises Ethiopian mobile numbers', () => {
    expect(normaliseEthiopianMobile('0912 345 678')).toBe('+251912345678');
    expect(normaliseEthiopianMobile('+251-712-345-678')).toBe('+251712345678');
    expect(normaliseEthiopianMobile('251912345678')).toBe('+251912345678');
    expect(normaliseEthiopianMobile('0812345678')).toBeNull();
    expect(normaliseEthiopianMobile('12345')).toBeNull();
  });

  it('masks wallet and bank destinations', () => {
    expect(normaliseDestination('telebirr', '0912345678')).toEqual({
      method: 'telebirr',
      value: '+251912345678',
      masked: 'Telebirr ••••5678',
    });
    const bank = normaliseDestination(
      'bank_transfer',
      'Commercial Bank of Ethiopia 1000-1234-5678',
    );
    expect(bank.value).toBe('Commercial Bank of Ethiopia 100012345678');
    expect(bank.masked).toBe('Commercial Bank of Ethiopia ••••5678');
  });

  it('rejects unknown methods and incomplete details', () => {
    expect(() => normaliseDestination('paypal', 'me@example.com')).toThrow(
      BadRequestException,
    );
    expect(() => normaliseDestination('cbe_birr', 'not a phone')).toThrow(
      BadRequestException,
    );
    expect(() => normaliseDestination('bank_transfer', '1000123456')).toThrow(
      BadRequestException,
    );
    expect(() =>
      normaliseDestination('bank_transfer', 'Awash Bank 123'),
    ).toThrow(BadRequestException);
  });
});

describe('coupons', () => {
  it('never discounts more than the price or less than zero', () => {
    expect(couponDiscount('percent', 20, 500_00n)).toBe(100_00n);
    expect(couponDiscount('percent', 100, 500_00n)).toBe(500_00n);
    expect(couponDiscount('fixed', '600', 500_00n)).toBe(500_00n);
    expect(couponDiscount('fixed', '50.5', 500_00n)).toBe(50_50n);
    expect(couponDiscount('fixed', '0', 500_00n)).toBe(0n);
  });

  it('normalises codes', () => {
    expect(normaliseCouponCode('  launch20 ')).toBe('LAUNCH20');
  });
});

describe('receipts', () => {
  it('extracts VAT from an inclusive total', () => {
    expect(inclusiveTax(115_00n, 15)).toBe(15_00n);
    expect(inclusiveTax(100_00n, 0)).toBe(0n);
  });

  it('numbers by Addis Ababa year', () => {
    // 22:30 UTC on 31 December is already 1 January in Addis Ababa (UTC+3).
    expect(businessYear(new Date('2026-12-31T22:30:00Z'))).toBe(2027);
    expect(businessYear(new Date('2026-12-31T20:30:00Z'))).toBe(2026);
    expect(formatDocumentNumber('R', 2026, 42)).toBe('AXM-R-2026-000042');
    expect(formatDocumentNumber('CN', 2027, 1)).toBe('AXM-CN-2027-000001');
  });
});

describe('FieldCipher', () => {
  const key = 'a'.repeat(64);

  it('round-trips and uses a fresh IV each time', () => {
    const cipher = new FieldCipher(key, 'payout-destination');
    const a = cipher.encrypt('+251912345678');
    const b = cipher.encrypt('+251912345678');
    expect(a).not.toBe(b);
    expect(a.startsWith('v1.')).toBe(true);
    expect(cipher.decrypt(a)).toBe('+251912345678');
  });

  it('detects tampering and keeps purposes apart', () => {
    const cipher = new FieldCipher(key, 'payout-destination');
    const token = cipher.encrypt('secret');
    const parts = token.split('.');
    parts[3] = Buffer.from('tampered').toString('base64url');
    expect(() => cipher.decrypt(parts.join('.'))).toThrow();
    expect(() =>
      new FieldCipher(key, 'other-purpose').decrypt(token),
    ).toThrow();
  });

  it('fingerprints deterministically without revealing the value', () => {
    const cipher = new FieldCipher(key, 'payout-destination');
    expect(cipher.fingerprint('x')).toBe(cipher.fingerprint('x'));
    expect(cipher.fingerprint('x')).not.toBe(
      new FieldCipher('b'.repeat(64), 'payout-destination').fingerprint('x'),
    );
  });

  it('requires a real key in production', () => {
    expect(() => resolveEncryptionKey({ NODE_ENV: 'production' })).toThrow();
    expect(() => new FieldCipher('short', 'x')).toThrow();
    expect(
      resolveEncryptionKey({ NODE_ENV: 'production', ENCRYPTION_KEY: key }),
    ).toBe(key);
  });
});
