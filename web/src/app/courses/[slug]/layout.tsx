import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import type { Locale } from '@/i18n/locales';
import JsonLd from '@/lib/seo/JsonLd';
import { alternatesFor, openGraphFor } from '@/lib/seo/metadata';
import { getPublic, imageUrl, siteUrl, summary } from '@/lib/seo/public-api';
import { breadcrumbs, courseSchema, personName, type PublicCourse } from '@/lib/seo/schema';

type Params = Promise<{ slug: string }>;

/** Published courses only: the API answers 404 to a reader with no session for anything else. */
function loadCourse(slug: string) {
  return getPublic<PublicCourse>(`/api/courses/${encodeURIComponent(slug)}`);
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const [course, locale] = await Promise.all([loadCourse(slug), getLocale() as Promise<Locale>]);
  if (!course) return {};
  const t = await getTranslations({ locale, namespace: 'meta' });
  const instructor = personName(course.instructor?.user) ?? t('instructorFallback');
  const description =
    summary(course.description) ?? t('courseDescription', { title: course.title, instructor });
  const image = imageUrl(course.thumbnail_url ?? course.thumbnail);
  const path = `/courses/${course.slug}`;
  return {
    title: course.title,
    description,
    // The slug is the one address for a course, also when it was opened by its id
    alternates: alternatesFor(locale, path),
    openGraph: openGraphFor(locale, t('siteName'), { title: course.title, description, image, path }),
    twitter: { card: image ? 'summary_large_image' : 'summary', title: course.title, description, ...(image ? { images: [image] } : {}) },
  };
}

export default async function CourseLayout({ children, params }: { children: React.ReactNode; params: Params }) {
  const { slug } = await params;
  const site = siteUrl();
  const course = site ? await loadCourse(slug) : null;
  if (!site || !course) return children;
  const t = await getTranslations({ locale: (await getLocale()) as Locale, namespace: 'meta' });
  return (
    <>
      <JsonLd
        data={[
          courseSchema(course, site, t('siteName')),
          breadcrumbs(site, [
            { name: t('breadcrumbHome'), path: '/' },
            { name: t('breadcrumbCourses'), path: '/courses' },
            { name: course.title, path: `/courses/${course.slug}` },
          ]),
        ]}
      />
      {children}
    </>
  );
}
