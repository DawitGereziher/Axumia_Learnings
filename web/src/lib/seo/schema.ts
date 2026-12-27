/** schema.org objects for the public pages (Google's Course, ProfilePage and Breadcrumb guidance). */
import { imageUrl, summary } from './public-api';

export interface PublicCourse {
  id: string;
  slug: string;
  title: string;
  description?: string | null;
  price?: string | number | null;
  currency?: string | null;
  language?: string | null;
  level?: string | null;
  thumbnail?: string | null;
  thumbnail_url?: string | null;
  updated_at?: string;
  avgRating?: number;
  _count?: { reviews?: number };
  instructor?: { id?: string; user?: { first_name?: string | null; last_name?: string | null } | null } | null;
}

export interface PublicInstructor {
  id: string;
  headline?: string | null;
  bio?: string | null;
  profile_image?: string | null;
  skills?: string[];
  avg_rating?: string | number | null;
  updated_at?: string;
  user?: { first_name?: string | null; last_name?: string | null; image?: string | null } | null;
}

export function personName(user?: { first_name?: string | null; last_name?: string | null } | null): string | undefined {
  const name = [user?.first_name, user?.last_name].filter(Boolean).join(' ').trim();
  return name || undefined;
}

export function organization(site: string, siteName: string) {
  return {
    '@type': 'Organization',
    '@id': `${site}/#organization`,
    name: siteName,
    url: site,
    logo: `${site}/logo.png`,
  };
}

export function courseSchema(course: PublicCourse, site: string, siteName: string) {
  const url = `${site}/courses/${course.slug}`;
  const price = Number(course.price ?? 0);
  const instructor = personName(course.instructor?.user);
  const reviews = course._count?.reviews ?? 0;
  return {
    '@context': 'https://schema.org',
    '@type': 'Course',
    '@id': url,
    url,
    name: course.title,
    description: summary(course.description, 500) ?? course.title,
    provider: organization(site, siteName),
    ...(course.language ? { inLanguage: course.language } : {}),
    ...(course.level ? { educationalLevel: course.level } : {}),
    ...(imageUrl(course.thumbnail_url ?? course.thumbnail) ? { image: imageUrl(course.thumbnail_url ?? course.thumbnail) } : {}),
    ...(instructor ? { creator: { '@type': 'Person', name: instructor } } : {}),
    offers: {
      '@type': 'Offer',
      category: price > 0 ? 'Paid' : 'Free',
      price: price.toFixed(2),
      priceCurrency: course.currency || 'ETB',
      availability: 'https://schema.org/InStock',
      url,
    },
    hasCourseInstance: {
      '@type': 'CourseInstance',
      courseMode: 'Online',
      courseWorkload: 'Self-paced',
    },
    ...(reviews > 0 && course.avgRating
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: course.avgRating,
            reviewCount: reviews,
            bestRating: 5,
            worstRating: 1,
          },
        }
      : {}),
  };
}

export function instructorSchema(profile: PublicInstructor, site: string) {
  const url = `${site}/instructors/${profile.id}`;
  const name = personName(profile.user) ?? 'Instructor';
  const image = imageUrl(profile.profile_image ?? profile.user?.image);
  return {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    url,
    ...(profile.updated_at ? { dateModified: profile.updated_at } : {}),
    mainEntity: {
      '@type': 'Person',
      name,
      url,
      ...(profile.headline ? { jobTitle: profile.headline } : {}),
      ...(summary(profile.bio, 300) ? { description: summary(profile.bio, 300) } : {}),
      ...(image ? { image } : {}),
      ...(profile.skills?.length ? { knowsAbout: profile.skills.slice(0, 10) } : {}),
    },
  };
}

export function breadcrumbs(site: string, items: Array<{ name: string; path: string }>) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      item: `${site}${item.path}`,
    })),
  };
}

export function websiteSchema(site: string, siteName: string) {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      organization(site, siteName),
      {
        '@type': 'WebSite',
        '@id': `${site}/#website`,
        url: site,
        name: siteName,
        publisher: { '@id': `${site}/#organization` },
        potentialAction: {
          '@type': 'SearchAction',
          target: { '@type': 'EntryPoint', urlTemplate: `${site}/courses?search={search_term_string}` },
          'query-input': 'required name=search_term_string',
        },
      },
    ],
  };
}
