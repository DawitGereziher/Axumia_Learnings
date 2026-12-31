/**
 * Sends errors the web app could not recover from to the API (POST /api/telemetry/client-errors),
 * which logs them and passes them to the same error tracking as the server's own errors
 * (platform checklist part 7). Sends no personal data: the place is the route pattern with ids
 * replaced, never the address, and the API strips emails, tokens and query strings again.
 */
import { splitLocalePrefix } from '@/i18n/locales';

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/+$/, '');
/** A page that keeps failing sends a handful of reports, not hundreds */
const MAX_PER_PAGE = 5;
const sent = new Set<string>();

/** /am/courses/123/learn → /courses/:id/learn; segments with digits or 24+ characters are ids */
export function routePattern(path: string): string {
  const [, rest] = splitLocalePrefix(path);
  const pattern = rest
    .split('/')
    .map((s) => (/\d/.test(s) || s.length >= 24 ? ':id' : s))
    .join('/')
    .replace(/[^A-Za-z0-9_/[\]().:-]/g, '');
  return (pattern || '/').slice(0, 120);
}

function kindOf(error: unknown): string {
  const name = error instanceof Error ? error.name : typeof error;
  return /^[A-Za-z0-9_.$<>-]{1,80}$/.test(name) ? name : 'Error';
}

export function reportClientError(error: unknown, where?: string): void {
  if (typeof window === 'undefined' || !API || process.env.NODE_ENV === 'test') return;
  const message = (error instanceof Error ? error.message : String(error ?? 'Unknown error')).slice(0, 1000);
  const key = `${kindOf(error)}:${message}`;
  if (sent.has(key) || sent.size >= MAX_PER_PAGE) return;
  sent.add(key);
  const body = {
    platform: 'web',
    kind: kindOf(error),
    message: message || 'Unknown error',
    stack: error instanceof Error && error.stack ? error.stack.slice(0, 8000) : undefined,
    where: where ?? routePattern(window.location.pathname),
    release: process.env.NEXT_PUBLIC_APP_VERSION || undefined,
    environment: process.env.NEXT_PUBLIC_APP_ENV || undefined,
  };
  // keepalive lets the report finish when the error leads to a reload
  fetch(`${API}/api/telemetry/client-errors`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    credentials: 'omit',
    keepalive: true,
  }).catch(() => undefined);
}
