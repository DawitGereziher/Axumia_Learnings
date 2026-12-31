import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import type { Locale } from '@/i18n/locales';
import { openGraphFor } from '@/lib/seo/metadata';

export async function generateMetadata(): Promise<Metadata> {
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations({ locale, namespace: 'meta' });
  return {
    // A layout's own title would stop the site name being added to the pages below it
    title: { default: `${t('instructorsTitle')} | ${t('siteName')}`, template: `%s | ${t('siteName')}` },
    description: t('instructorsDescription'),
    openGraph: openGraphFor(locale, t('siteName'), {
      title: t('instructorsTitle'),
      description: t('instructorsDescription'),
      path: '/instructors',
    }),
  };
}

export default function InstructorsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
