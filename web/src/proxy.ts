import { NextResponse, type NextRequest } from 'next/server';
import { buildCsp, securityHeaders } from '@/lib/security/csp';

/**
 * Runs before every page: makes a fresh nonce, sets the Content Security Policy and the other security
 * headers. Next.js reads the nonce from the request's CSP header and adds it to its own scripts.
 *
 * CSP_REPORT_ONLY=true sends the policy as Content-Security-Policy-Report-Only, for a first rollout;
 * CSP_REPORT_URI collects violation reports.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const dev = process.env.NODE_ENV === 'development';
  const csp = buildCsp({
    nonce,
    dev,
    apiUrl: process.env.NEXT_PUBLIC_API_URL,
    reportUri: process.env.CSP_REPORT_URI || undefined,
  });
  const header = process.env.CSP_REPORT_ONLY === 'true'
    ? 'Content-Security-Policy-Report-Only'
    : 'Content-Security-Policy';

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set(header, csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set(header, csp);
  for (const [name, value] of Object.entries(securityHeaders(dev))) response.headers.set(name, value);
  return response;
}

export const config = {
  matcher: [
    {
      source: '/((?!api|_next/static|_next/image|favicon.ico|logo.svg|logo.png|assets/).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
