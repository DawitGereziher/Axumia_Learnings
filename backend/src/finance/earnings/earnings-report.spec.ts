import { BadRequestException } from '@nestjs/common';
import { DEFAULT_TZ, fold, validTimeZone } from './earnings-report.service';

describe('earnings report (part 28)', () => {
  it('turns ledger postings into gross, refunds, fees and net', () => {
    const out = fold([
      { bucket: '2026-12', kind: 'sale', cls: 'gateway', total: 65000n },
      { bucket: '2026-12', kind: 'sale', cls: 'commission', total: -9750n },
      { bucket: '2026-12', kind: 'sale', cls: 'share', total: -55250n },
      { bucket: '2026-12', kind: 'refund', cls: 'gateway', total: -65000n },
      { bucket: '2026-12', kind: 'refund', cls: 'commission', total: 9750n },
      { bucket: '2026-12', kind: 'refund', cls: 'share', total: 55250n },
      { bucket: '2026-12', kind: 'sale', cls: 'gateway', total: 65000n },
      { bucket: '2026-12', kind: 'sale', cls: 'commission', total: -9750n },
      { bucket: '2026-12', kind: 'sale', cls: 'share', total: -55250n },
    ]);
    expect(out.get('2026-12')).toEqual({
      gross: 130000n,
      refunded: 65000n,
      fees: 9750n,
      net: 55250n,
    });
  });

  it('uses the platform time zone unless a real one is named', () => {
    expect(validTimeZone()).toBe(DEFAULT_TZ);
    expect(validTimeZone('Europe/Berlin')).toBe('Europe/Berlin');
    expect(() => validTimeZone('Mars/Base')).toThrow(BadRequestException);
  });
});
