import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import type { Locale } from '@/i18n/locales';
import JsonLd from '@/lib/seo/JsonLd';
import { alternatesFor, openGraphFor } from '@/lib/seo/metadata';
import { getPublic, imageUrl, siteUrl, summary } from '@/lib/seo/public-api';
import { breadcrumbs, instructorSchema, personName, type PublicInstructor } from '@/lib/seo/schema';

type Params = Promise<{ id: string }>;
type Profile = PublicInstructor & { is_active?: boolean };

function loadProfile(id: string) {
  return getPublic<Profile>(`/api/users/instructors/${encodeURIComponent(id)}/public`);
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { id } = await params;
  const [profile, locale] = await Promise.all([loadProfile(id), getLocale() as Promise<Locale>]);
  if (!profile) return {};
  const t = await getTranslations({ locale, namespace: 'meta' });
  const name = personName(profile.user) ?? t('instructorFallback');
  const title = profile.headline ? `${name}: ${profile.headline}` : name;
  const description = summary(profile.bio) ?? t('instructorDescription', { name });
  const image = imageUrl(profile.profile_image ?? profile.user?.image);
  const path = `/instructors/${profile.id}`;
  return {
    title,
    description,
    alternates: alternatesFor(locale, path),
    openGraph: openGraphFor(locale, t('siteName'), { title, description, image, path, type: 'profile' }),
    // A paused profile stays reachable by its link but is left out of search results
    ...(profile.is_active === false ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function InstructorLayout({ children, params }: { children: React.ReactNode; params: Params }) {
  const { id } = await params;
  const site = siteUrl();
  const profile = site ? await loadProfile(id) : null;
  if (!site || !profile || profile.is_active === false) return children;
  const t = await getTranslations({ locale: (await getLocale()) as Locale, namespace: 'meta' });
  const name = personName(profile.user) ?? t('instructorFallback');
  return (
    <>
      <JsonLd
        data={[
          instructorSchema(profile, site),
          breadcrumbs(site, [
            { name: t('breadcrumbHome'), path: '/' },
            { name: t('breadcrumbInstructors'), path: '/instructors' },
            { name, path: `/instructors/${profile.id}` },
          ]),
        ]}
      />
      {children}
    </>
  );
}
