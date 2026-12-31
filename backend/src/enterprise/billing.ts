/** Seat invoice arithmetic. Amounts are whole cents (santim) to avoid rounding drift. */

export const DEFAULT_VAT_BP = 1500; // Ethiopian VAT, 15%

export interface InvoiceLines {
  seats: number;
  unit_price_cents: number;
  months: number;
  subtotal_cents: number;
  vat_rate_bp: number;
  vat_cents: number;
  total_cents: number;
}

/** Whole months from period start to the day before period end + 1, at least 1. */
export function monthsBetween(start: Date, end: Date): number {
  const m =
    (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    (end.getUTCMonth() - start.getUTCMonth()) +
    (end.getUTCDate() >= start.getUTCDate() ? 1 : 0);
  return Math.max(1, m);
}

export function invoiceLines(
  seats: number,
  monthlySeatPriceCents: number,
  start: Date,
  end: Date,
  vatBp: number,
): InvoiceLines {
  const months = monthsBetween(start, end);
  const subtotal = seats * monthlySeatPriceCents * months;
  const vat = Math.round((subtotal * vatBp) / 10_000);
  return {
    seats,
    unit_price_cents: monthlySeatPriceCents,
    months,
    subtotal_cents: subtotal,
    vat_rate_bp: vatBp,
    vat_cents: vat,
    total_cents: subtotal + vat,
  };
}

export function invoiceNumber(year: number, seq: number): string {
  return `AXM-${year}-${String(seq).padStart(6, '0')}`;
}

/** Ethiopian TINs are 10 digits. */
export const validTin = (tin: string) => /^\d{10}$/.test(tin);

export function formatBirr(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const v = Math.abs(cents);
  const whole = Math.floor(v / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}${whole}.${String(v % 100).padStart(2, '0')}`;
}
