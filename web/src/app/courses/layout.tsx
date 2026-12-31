import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import type { Locale } from '@/i18n/locales';
import { openGraphFor } from '@/lib/seo/metadata';

export async function generateMetadata(): Promise<Metadata> {
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations({ locale, namespace: 'meta' });
  return {
    // A layout's own title would stop the site name being added to the pages below it
    title: { default: `${t('catalogTitle')} | ${t('siteName')}`, template: `%s | ${t('siteName')}` },
    description: t('catalogDescription'),
    openGraph: openGraphFor(locale, t('siteName'), {
      title: t('catalogTitle'),
      description: t('catalogDescription'),
      path: '/courses',
    }),
  };
}

export default function CoursesLayout({ children }: { children: React.ReactNode }) {
  return children;
}
