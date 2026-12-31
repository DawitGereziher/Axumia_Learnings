import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { Inter, Outfit } from 'next/font/google';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import './globals.css';
import './tokens.css';
import { AuthProvider } from '@/context/AuthContext';
import { ToastProvider } from '@/components/Toast';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import ClientErrorListener from '@/components/ClientErrorListener';
import OfflineWorker from '@/components/OfflineWorker';
import ApiInitializer from '@/components/ApiInitializer';
import PrivacyPrompt from '@/components/PrivacyPrompt';
import EmailVerificationPrompt from '@/components/EmailVerificationPrompt';
import PreferenceSync from '@/components/PreferenceSync';
import SkipLink from '@/components/SkipLink';
import { LanguageProvider } from '@/context/LanguageContext';
import { ThemeProvider } from '@/context/ThemeContext';
import { PATH_HEADER, direction, type Locale } from '@/i18n/locales';
import { alternatesFor, isPrivatePath, openGraphFor } from '@/lib/seo/metadata';
import { siteUrl } from '@/lib/seo/public-api';
import { resolveCalendar } from '@/i18n/request';

const inter  = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });
const outfit = Outfit({ subsets: ['latin'], variable: '--font-outfit', display: 'swap' });

export async function generateMetadata(): Promise<Metadata> {
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations({ locale, namespace: 'meta' });
  const path = (await headers()).get(PATH_HEADER) ?? '/';
  const site = siteUrl();
  const isPrivate = isPrivatePath(path);
  const alternates = isPrivate ? undefined : alternatesFor(locale, path);

  return {
    ...(site ? { metadataBase: new URL(site) } : {}),
    title: { default: t('title'), template: `%s | ${t('siteName')}` },
    description: t('description'),
    keywords: ['AXumia Learnings', 'online learning ethiopia', 'amharic courses', 'tutoring ethiopia', 'telebirr education', 'ethiopian e-learning'],
    authors: [{ name: t('siteName') }],
    icons: { icon: '/logo.svg', shortcut: '/logo.svg', apple: '/logo.png' },
    alternates,
    openGraph: openGraphFor(locale, t('siteName'), {
      title: t('title'),
      description: t('ogDescription'),
      image: site ? `${site}/logo.png` : undefined,
      path,
    }),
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
                  <ClientErrorListener />
                  <OfflineWorker />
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
