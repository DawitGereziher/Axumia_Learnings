/**
 * Server-side reads of public API data for metadata, structured data and the sitemap.
 * Uses API_INTERNAL_URL (the in-cluster address) when set. Answers are cached by Next.js for
 * `revalidate` seconds, and a failure returns null so a page never breaks over SEO data.
 */
export function apiBase(): string {
  return (
    process.env.API_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:3000'
  ).replace(/\/+$/, '');
}

export async function getPublic<T>(path: string, revalidate = 300): Promise<T | null> {
  try {
    const res = await fetch(`${apiBase()}${path}`, {
      next: { revalidate },
      signal: AbortSignal.timeout(3000),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/**
 * The site's public address, without a trailing slash. SITE_URL is read when the server runs,
 * so one image serves any host; NEXT_PUBLIC_SITE_URL is the older name, fixed at build time.
 */
export function siteUrl(): string | null {
  const value = process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL;
  return value?.replace(/\/+$/, '') || null;
}

/** First `max` characters of plain text, cut at a word, for meta descriptions. */
export function summary(text: string | null | undefined, max = 160): string | undefined {
  const plain = (text ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!plain) return undefined;
  if (plain.length <= max) return plain;
  const cut = plain.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max * 0.6))}…`;
}

/** An absolute URL for an image the API returned (full URL or storage key). */
export function imageUrl(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  if (/^https:\/\//.test(value)) return value;
  const domain = process.env.NEXT_PUBLIC_R2_PUBLIC_DOMAIN?.replace(/\/+$/, '');
  return domain ? `${domain}/${value.replace(/^\/+/, '')}` : undefined;
}
