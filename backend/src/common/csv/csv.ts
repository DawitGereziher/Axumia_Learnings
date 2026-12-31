/**
 * CSV writing (RFC 4180) that is also safe to open in a spreadsheet.
 *
 * - A field holding a quote, comma, CR or LF is wrapped in quotes and its quotes doubled.
 * - A text field starting with = + - @ (or a tab or CR, which some spreadsheets skip before
 *   such a character) is prefixed with a single quote, so it is shown as text and never run
 *   as a formula (OWASP "CSV injection"). Numbers, and text that is just a decimal number
 *   such as "-12.50", are written as they are, so a negative amount stays a number.
 */
export type CsvValue =
  string | number | bigint | boolean | Date | null | undefined;

const FORMULA_START = /^[=+\-@\t\r]/;
/** A plain decimal number such as "-12.50": cannot be a formula, so kept as a number. */
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;
const NEEDS_QUOTES = /[",\r\n]/;

export function escapeCsvField(
  value: CsvValue | { toString(): string },
): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'bigint') {
    return String(value);
  }
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  let text = value instanceof Date ? value.toISOString() : String(value);
  if (FORMULA_START.test(text) && !PLAIN_NUMBER.test(text)) text = `'${text}`;
  if (NEEDS_QUOTES.test(text) || text !== text.trim()) {
    text = `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/** One CSV document: a header row and data rows, CRLF line endings, ending with a line break. */
export function toCsv(
  header: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<CsvValue | { toString(): string }>>,
): string {
  const lines = [header, ...rows].map((r) => r.map(escapeCsvField).join(','));
  return lines.join('\r\n') + '\r\n';
}
