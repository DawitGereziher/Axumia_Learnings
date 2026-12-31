import { NextResponse, type NextRequest } from 'next/server';
import { TELEGRAM_FRAME_ANCESTORS, buildCsp, isLtiPath, isTelegramAppPath, parseOrigins, securityHeaders } from '@/lib/security/csp';
import { LOCALE_COOKIE, LOCALE_HEADER, PATH_HEADER, isLocale, splitLocalePrefix } from '@/i18n/locales';

/**
 * Runs before every page: makes a fresh nonce, sets the Content Security Policy and the other security
 * headers. Next.js reads the nonce from the request's CSP header and adds it to its own scripts.
 *
 * CSP_REPORT_ONLY=true sends the policy as Content-Security-Policy-Report-Only, for a first rollout;
 * CSP_REPORT_URI collects violation reports.
 *
 * The /lti pages may be framed by the LMS origins in LTI_FRAME_ANCESTORS (and post the content picker's
 * answer back to them). The Telegram mini app's entry, /tg, may be framed by Telegram Web (phase D). CONTENT_ORIGIN is the course package host the player frames.
 *
 * An address that starts with a language (/am/courses) shows the same page in that language: the
 * proxy serves /courses and tells the server which language to use (phase 6, N-03).
 */
export function proxy(request: NextRequest) {
  const [prefix, path] = splitLocalePrefix(request.nextUrl.pathname);

  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const dev = process.env.NODE_ENV === 'development';
  const telegram = isTelegramAppPath(path);
  const framable = isLtiPath(path) || telegram;
  const csp = buildCsp({
    nonce,
    dev,
    apiUrl: process.env.NEXT_PUBLIC_API_URL,
    reportUri: process.env.CSP_REPORT_URI || undefined,
    contentOrigin: process.env.CONTENT_ORIGIN || undefined,
    lmsOrigins: telegram
      ? TELEGRAM_FRAME_ANCESTORS
      : framable ? parseOrigins(process.env.LTI_FRAME_ANCESTORS) : undefined,
  });
  const header = process.env.CSP_REPORT_ONLY === 'true'
    ? 'Content-Security-Policy-Report-Only'
    : 'Content-Security-Policy';

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set(header, csp);
  requestHeaders.set(PATH_HEADER, path);
  requestHeaders.delete(LOCALE_HEADER);
  if (prefix) requestHeaders.set(LOCALE_HEADER, prefix);

  let response: NextResponse;
  if (prefix) {
    const url = request.nextUrl.clone();
    url.pathname = path;
    response = NextResponse.rewrite(url, { request: { headers: requestHeaders } });
    // Following a link in one language keeps the reader in it
    response.cookies.set(LOCALE_COOKIE, prefix, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' });
  } else {
    response = NextResponse.next({ request: { headers: requestHeaders } });
  }
  response.headers.set(header, csp);
  for (const [name, value] of Object.entries(securityHeaders(dev, framable))) response.headers.set(name, value);
  const cookieLocale = request.cookies.get(LOCALE_COOKIE)?.value;
  response.headers.set('Content-Language', prefix ?? (isLocale(cookieLocale) ? cookieLocale : 'en'));
  response.headers.append('Vary', 'Cookie, Accept-Language');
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
    // Language-prefixed addresses must be rewritten even when prefetched
    // Literal list: Next.js reads this config at build time (keep in step with src/i18n/locales.ts)
    '/(en|am|om|ti|ar|fr|es|de)/:path*',
    '/(en|am|om|ti|ar|fr|es|de)',
  ],
};
