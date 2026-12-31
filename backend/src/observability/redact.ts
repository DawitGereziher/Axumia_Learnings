/**
 * Removes secrets and personal data from text before it is written to a log or sent to error
 * tracking. Log lines are kept for weeks and read by more people than the database, so they must
 * never hold a password, token, signed link or a person's email address.
 *
 * This is a safety net: code should not log these in the first place.
 */

const RULES: Array<
  [RegExp, string | ((match: string, ...groups: string[]) => string)]
> = [
  // Authorization header values
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 [redacted]'],
  // JSON Web Tokens (header.payload.signature, base64url)
  [
    /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g,
    '[redacted-jwt]',
  ],
  // key=value or "key": "value" pairs whose key names a secret
  [
    /((?:password|passwd|secret|token|api[_-]?key|access[_-]?key|authorization|cookie|signature|otp|code_verifier|client_secret|refresh_token|access_token|id_token|x-amz-signature|sig)["']?\s*[=:]\s*["']?)([^"'\s&,;}]+)/gi,
    '$1[redacted]',
  ],
  // Email addresses: keep the domain, hide the mailbox
  [
    /\b([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g,
    (_m: string, first: string, domain: string) => `${first}***@${domain}`,
  ],
];

export function redact(text: string): string {
  let out = text;
  for (const [pattern, replacement] of RULES) {
    out = out.replace(pattern, replacement as string);
  }
  return out;
}

/** Field names that are always dropped from structured values. */
const SECRET_KEY =
  /^(password|passwd|secret|token|api[_-]?key|authorization|cookie|set-cookie|otp|verification_?code|refresh_?token|access_?token|id_?token|client_?secret|signature|card|cvv|pan|account_?number|fayda|tin)$/i;

/** Copies a value for logging with secret fields replaced and strings redacted (depth-limited). */
export function redactValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redact(value);
  if (typeof value !== 'object') return value;
  if (depth >= 5) return '[truncated]';
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redact(value.message),
      stack: value.stack ? redact(value.stack) : undefined,
    };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((v) => redactValue(v, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SECRET_KEY.test(key) ? '[redacted]' : redactValue(v, depth + 1);
  }
  return out;
}
