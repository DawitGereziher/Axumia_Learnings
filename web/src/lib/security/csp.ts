/**
 * Content Security Policy for the web app (W3C CSP Level 3, OWASP ASVS 5.0 V3.4).
 *
 * Scripts: only those carrying this response's nonce, plus scripts they load ('strict-dynamic'), so the
 * YouTube player API can load while injected markup cannot run code. Styles allow inline because the UI
 * uses React style attributes and <style> blocks; script injection is the risk CSP is here to stop.
 * Every other directive lists the hosts the app really uses.
 */

export interface CspOptions {
  nonce: string;
  /** Public API origin, e.g. https://api.axumia.com (NEXT_PUBLIC_API_URL). */
  apiUrl?: string;
  /** React needs eval for better error stacks in development only. */
  dev?: boolean;
  /** Where browsers send violation reports, if anywhere. */
  reportUri?: string;
}

const MEDIA_HOSTS = ['https://*.r2.dev', 'https://*.r2.cloudflarestorage.com'];
const IMAGE_HOSTS = [
  ...MEDIA_HOSTS,
  'https://i.ytimg.com',
  'https://*.googleusercontent.com',
  'https://images.unsplash.com',
];
const YOUTUBE = ['https://www.youtube.com', 'https://www.youtube-nocookie.com'];

function origin(url?: string): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

export function buildCsp({ nonce, apiUrl, dev = false, reportUri }: CspOptions): string {
  const api = origin(apiUrl);
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(dev ? ["'unsafe-eval'"] : [])],
    'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    'font-src': ["'self'", 'data:', 'https://fonts.gstatic.com'],
    'img-src': ["'self'", 'data:', 'blob:', ...IMAGE_HOSTS],
    'media-src': ["'self'", 'blob:', ...MEDIA_HOSTS],
    'connect-src': ["'self'", ...(api ? [api] : []), ...MEDIA_HOSTS, ...(dev ? ['ws:', 'wss:'] : [])],
    'frame-src': [...YOUTUBE],
    'worker-src': ["'self'", 'blob:'],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  const parts = Object.entries(directives).map(([k, v]) => `${k} ${v.join(' ')}`);
  if (!dev) parts.push('upgrade-insecure-requests');
  if (reportUri) parts.push(`report-uri ${reportUri}`);
  return parts.join('; ');
}

/** Headers sent with every page, alongside the CSP. */
export function securityHeaders(dev: boolean): Record<string, string> {
  return {
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    ...(dev ? {} : { 'Strict-Transport-Security': 'max-age=63072000; includeSubDomains' }),
  };
}
