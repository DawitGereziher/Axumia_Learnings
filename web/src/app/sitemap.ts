import type { MetadataRoute } from 'next';
import { completeLocales, localisedPath } from '@/i18n/locales';
import { getPublic, siteUrl } from '@/lib/seo/public-api';

// Built when asked for, from API answers cached for an hour (getPublic), so new courses show up
// without a new build.
export const dynamic = 'force-dynamic';

const STATIC_PAGES: Array<{ path: string; priority: number; changeFrequency: 'daily' | 'weekly' | 'monthly' }> = [
  { path: '/', priority: 1, changeFrequency: 'daily' },
  { path: '/courses', priority: 0.9, changeFrequency: 'daily' },
  { path: '/instructors', priority: 0.8, changeFrequency: 'weekly' },
  { path: '/leaderboard', priority: 0.4, changeFrequency: 'daily' },
  { path: '/privacy', priority: 0.2, changeFrequency: 'monthly' },
  { path: '/terms', priority: 0.2, changeFrequency: 'monthly' },
  { path: '/cookies', priority: 0.2, changeFrequency: 'monthly' },
  { path: '/accessibility', priority: 0.2, changeFrequency: 'monthly' },
];

/** A sitemap holds at most 50,000 addresses; these caps keep well under it. */
const PAGE_SIZE = 100;
const MAX_PAGES = 100;

interface Page<T> { data?: T[]; total?: number }

async function all<T>(path: string): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const sep = path.includes('?') ? '&' : '?';
    const res = await getPublic<Page<T>>(`${path}${sep}page=${page}&limit=${PAGE_SIZE}`, 3600);
    const batch = res?.data ?? [];
    items.push(...batch);
    if (batch.length < PAGE_SIZE || items.length >= (res?.total ?? 0)) break;
  }
  return items;
}

function entry(site: string, path: string, extra: Omit<MetadataRoute.Sitemap[number], 'url'>) {
  return {
    url: `${site}${path}`,
    alternates: {
      languages: Object.fromEntries(completeLocales.map((l) => [l, `${site}${localisedPath(l, path)}`])),
    },
    ...extra,
  };
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const site = siteUrl();
  if (!site) return [];
  const [courses, instructors] = await Promise.all([
    all<{ slug: string; updated_at?: string }>('/api/courses'),
    all<{ id: string; updated_at?: string }>('/api/users/instructors'),
  ]);
  return [
    ...STATIC_PAGES.map((p) => entry(site, p.path, { changeFrequency: p.changeFrequency, priority: p.priority })),
    ...courses
      .filter((c) => c.slug)
      .map((c) =>
        entry(site, `/courses/${c.slug}`, {
          ...(c.updated_at ? { lastModified: new Date(c.updated_at) } : {}),
          changeFrequency: 'weekly',
          priority: 0.8,
        }),
      ),
    ...instructors.map((i) =>
      entry(site, `/instructors/${i.id}`, {
        ...(i.updated_at ? { lastModified: new Date(i.updated_at) } : {}),
        changeFrequency: 'weekly',
        priority: 0.6,
      }),
    ),
  ];
}
