import type { MetadataRoute } from 'next';
import { disallowedPaths } from '@/lib/seo/metadata';
import { siteUrl } from '@/lib/seo/public-api';

export const dynamic = 'force-dynamic';

export default function robots(): MetadataRoute.Robots {
  const site = siteUrl();
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/api/', '/auth/', ...disallowedPaths()] }],
    ...(site ? { sitemap: `${site}/sitemap.xml`, host: site } : {}),
  };
}
