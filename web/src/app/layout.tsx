import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { Inter, Outfit } from 'next/font/google';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import './globals.css';
import { AuthProvider } from '@/context/AuthContext';
import { ToastProvider } from '@/components/Toast';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import ApiInitializer from '@/components/ApiInitializer';
import PrivacyPrompt from '@/components/PrivacyPrompt';
import EmailVerificationPrompt from '@/components/EmailVerificationPrompt';
import PreferenceSync from '@/components/PreferenceSync';
import SkipLink from '@/components/SkipLink';
import { LanguageProvider } from '@/context/LanguageContext';
import { ThemeProvider } from '@/context/ThemeContext';
import { PATH_HEADER, direction, locales, localisedPath, type Locale } from '@/i18n/locales';
import { resolveCalendar } from '@/i18n/request';

const inter  = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });
const outfit = Outfit({ subsets: ['latin'], variable: '--font-outfit', display: 'swap' });

/** Open Graph wants language_TERRITORY */
const OG_LOCALE: Record<Locale, string> = {
  en: 'en_US', am: 'am_ET', om: 'om_ET', ti: 'ti_ET', ar: 'ar_SA', fr: 'fr_FR', es: 'es_ES', de: 'de_DE',
};

/** Pages that are private to a signed-in user get no language alternates. */
const PRIVATE_PREFIXES = ['/admin', '/dashboard', '/instructor/', '/my-courses', '/settings', '/receipts', '/wishlist', '/lti', '/oauth-success', '/payment-'];

export async function generateMetadata(): Promise<Metadata> {
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations({ locale, namespace: 'meta' });
  const path = (await headers()).get(PATH_HEADER) ?? '/';
  const site = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, '');
  const isPrivate = PRIVATE_PREFIXES.some((p) => path.startsWith(p));

  // hreflang: one address per language plus x-default (Google's guidance), only when the site's address is known
  const alternates: Metadata['alternates'] =
    site && !isPrivate
      ? {
          canonical: `${site}${localisedPath(locale, path)}`,
          languages: {
            ...Object.fromEntries(locales.map((l) => [l, `${site}${localisedPath(l, path)}`])),
            'x-default': `${site}${path}`,
          },
        }
      : undefined;

  return {
    ...(site ? { metadataBase: new URL(site) } : {}),
    title: { default: t('title'), template: `%s | ${t('siteName')}` },
    description: t('description'),
    keywords: ['AXumia Learnings', 'online learning ethiopia', 'amharic courses', 'tutoring ethiopia', 'telebirr education', 'ethiopian e-learning'],
    authors: [{ name: t('siteName') }],
    icons: { icon: '/logo.svg', shortcut: '/logo.svg', apple: '/logo.png' },
    alternates,
    openGraph: {
      title: t('title'),
      description: t('ogDescription'),
      type: 'website',
      locale: OG_LOCALE[locale],
      alternateLocale: locales.filter((l) => l !== locale).map((l) => OG_LOCALE[l]),
      siteName: t('siteName'),
    },
    twitter: { card: 'summary_large_image', title: t('siteName'), description: t('ogDescription') },
    robots: { index: !isPrivate, follow: true },
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading the request makes every page render per request, which the CSP nonce needs (see src/proxy.ts).
  await headers();
  const locale = (await getLocale()) as Locale;
  const calendar = await resolveCalendar();
  return (
    <html lang={locale} dir={direction(locale)} className={`${inter.variable} ${outfit.variable}`} data-theme="dark">
      <body style={{ fontFamily: 'var(--font-inter), sans-serif' }}>
        <NextIntlClientProvider>
          <SkipLink />
          <ThemeProvider>
            <LanguageProvider calendar={calendar}>
              <AuthProvider>
                <PreferenceSync />
                <ToastProvider>
                  {/* Wires toast + session-expiry into the global API client */}
                  <ApiInitializer />
                  <PrivacyPrompt />
                  <EmailVerificationPrompt />
                  <ErrorBoundary>
                    {children}
                  </ErrorBoundary>
                </ToastProvider>
              </AuthProvider>
            </LanguageProvider>
          </ThemeProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
