/**
 * Shared pieces of page metadata. Next.js replaces a parent's `openGraph` and `alternates`
 * when a page sets its own, so pages build them with these helpers to keep the site-wide parts.
 */
import type { Metadata } from 'next';
import { completeLocales, locales, localisedPath, type Locale } from '@/i18n/locales';
import { siteUrl } from './public-api';

/** Open Graph wants language_TERRITORY */
export const OG_LOCALE: Record<Locale, string> = {
  en: 'en_US', am: 'am_ET', om: 'om_ET', ti: 'ti_ET', ar: 'ar_SA', fr: 'fr_FR', es: 'es_ES', de: 'de_DE',
};

/**
 * Pages that are private to a signed-in user, or only reached from a link (a certificate check),
 * are kept out of search results and get no language alternates.
 */
const PRIVATE_PREFIXES = [
  '/admin', '/dashboard', '/instructor/', '/my-courses', '/settings', '/receipts', '/wishlist', '/lti', '/certificates', '/messages',
  '/oauth-success', '/payment-', '/account', '/notifications', '/verify', '/verify-email', '/reset-password',
  '/guardian-consent', '/book-session/', '/help-requests/',
];

export function isPrivatePath(path: string): boolean {
  return PRIVATE_PREFIXES.some((p) => path.startsWith(p)) || /^\/courses\/[^/]+\/learn(\/|$)/.test(path);
}

/**
 * Paths for robots.txt: the prefixes above in every language. A certificate check stays
 * crawlable, so search engines can read its noindex and drop it.
 */
export function disallowedPaths(): string[] {
  const base = [...PRIVATE_PREFIXES.filter((p) => p !== '/verify'), '/courses/*/learn'];
  return [...base, ...locales.filter((l) => l !== 'en').flatMap((l) => base.map((p) => `/${l}${p}`))];
}

/**
 * canonical plus one hreflang address per fully translated language and x-default (Google's
 * guidance). A partly translated language is left out: its pages are mostly English.
 */
export function alternatesFor(locale: Locale, path: string): Metadata['alternates'] {
  const site = siteUrl();
  if (!site) return undefined;
  return {
    canonical: `${site}${localisedPath(locale, path)}`,
    languages: {
      ...Object.fromEntries(completeLocales.map((l) => [l, `${site}${localisedPath(l, path)}`])),
      'x-default': `${site}${path}`,
    },
  };
}

export function openGraphFor(
  locale: Locale,
  siteName: string,
  page: { title: string; description?: string; type?: 'website' | 'profile' | 'article'; image?: string; path?: string },
): NonNullable<Metadata['openGraph']> {
  const site = siteUrl();
  return {
    title: page.title,
    ...(page.description ? { description: page.description } : {}),
    type: page.type ?? 'website',
    locale: OG_LOCALE[locale],
    alternateLocale: locales.filter((l) => l !== locale).map((l) => OG_LOCALE[l]),
    siteName,
    ...(site && page.path ? { url: `${site}${localisedPath(locale, page.path)}` } : {}),
    ...(page.image ? { images: [{ url: page.image, alt: page.title }] } : {}),
  };
}
