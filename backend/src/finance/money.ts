/**
 * Money helpers. All arithmetic is done in integer minor units (santim, 1/100 birr) held in
 * bigint, so no floating-point rounding ever reaches the ledger. Values cross the database
 * boundary as Prisma Decimal / string / number and are converted here exactly once.
 */

export type MoneyInput = string | number | bigint | { toString(): string };

const MINOR_PER_MAJOR = 100n;
const DECIMAL_PATTERN = /^(-)?(\d+)(?:\.(\d{1,}))?$/;

/** Convert a decimal amount (e.g. "1234.5", Prisma.Decimal, 99.99) to minor units, rounding half up. */
export function toMinor(value: MoneyInput): bigint {
  if (typeof value === 'bigint') return value * MINOR_PER_MAJOR;
  const text =
    typeof value === 'number' ? numberToPlain(value) : value.toString().trim();
  const match = DECIMAL_PATTERN.exec(text);
  if (!match) throw new RangeError(`Not a decimal amount: ${text}`);
  const [, sign, whole, fraction = ''] = match;
  const padded = (fraction + '000').slice(0, 3);
  let minor = BigInt(whole) * MINOR_PER_MAJOR + BigInt(padded.slice(0, 2));
  if (Number(padded[2]) >= 5) minor += 1n;
  return sign ? -minor : minor;
}

/** Minor units → decimal string with two places ("1234.50"), suitable for Prisma Decimal columns. */
export function fromMinor(minor: bigint): string {
  const negative = minor < 0n;
  const abs = negative ? -minor : minor;
  const whole = abs / MINOR_PER_MAJOR;
  const cents = (abs % MINOR_PER_MAJOR).toString().padStart(2, '0');
  return `${negative ? '-' : ''}${whole.toString()}.${cents}`;
}

/** Minor units → JavaScript number of major units, for JSON responses only (never for arithmetic). */
export function minorToNumber(minor: bigint): number {
  return Number(fromMinor(minor));
}

/** a × numerator / denominator, rounded half up (non-negative inputs). */
export function mulDivRound(
  a: bigint,
  numerator: bigint,
  denominator: bigint,
): bigint {
  if (denominator <= 0n) throw new RangeError('denominator must be positive');
  if (a < 0n || numerator < 0n)
    throw new RangeError('mulDivRound expects non-negative values');
  const product = a * numerator;
  const quotient = product / denominator;
  const remainder = product % denominator;
  return remainder * 2n >= denominator ? quotient + 1n : quotient;
}

/** Percentage of an amount in minor units; percent may have up to two decimals (e.g. 15, 2.5). */
export function percentOf(minor: bigint, percent: MoneyInput): bigint {
  const basisPoints = toMinor(percent); // 15 % → 1500 basis points of 1/100 %
  return mulDivRound(minor, basisPoints, 10_000n);
}

/**
 * Split a refund (or any partial amount) of a payment proportionally between the platform fee
 * and the instructor's share, so that refunding the whole payment returns exactly the original
 * fee and share. `alreadyFee` is the fee portion already returned by earlier partial refunds.
 */
export function splitProportionally(args: {
  gross: bigint;
  fee: bigint;
  part: bigint;
  alreadyRefunded: bigint;
  alreadyFee: bigint;
}): { fee: bigint; instructor: bigint } {
  const { gross, fee, part, alreadyRefunded, alreadyFee } = args;
  if (part <= 0n) throw new RangeError('part must be positive');
  if (alreadyRefunded + part > gross)
    throw new RangeError('part exceeds what is left to refund');
  // Cumulative method: fee returned after this refund = round(totalRefunded × fee / gross).
  const cumulativeFee =
    alreadyRefunded + part === gross
      ? fee
      : mulDivRound(alreadyRefunded + part, fee, gross === 0n ? 1n : gross);
  const feePart = cumulativeFee - alreadyFee;
  return { fee: feePart, instructor: part - feePart };
}

function numberToPlain(value: number): string {
  if (!Number.isFinite(value))
    throw new RangeError(`Not a finite amount: ${value}`);
  // toFixed(3) keeps one extra digit for half-up rounding and avoids exponent notation.
  return value.toFixed(3);
}
