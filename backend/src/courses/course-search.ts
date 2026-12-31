import { Prisma } from '@prisma/client';

/**
 * Course search (platform checklist part 4, docs/SEARCH.md).
 *
 * Postgres full-text search over `courses.search_vector` (title, tags, learning objectives,
 * description; kept current by a trigger), in two ways at once:
 *   - English with stemming and web-search syntax: "learning python" matches "Learn Python",
 *     quoted phrases and -exclusions work;
 *   - every word as written, as a prefix: Amharic, Afaan Oromo and Tigrinya words, and
 *     unfinished words while someone is typing ("prog" finds "programming").
 * Results are ranked: title matches above tags, objectives and description.
 *
 * When nothing matches, a trigram fallback finds titles that are spelled almost the same
 * ("pyhton" finds "Python"), and the answer is marked `fuzzy` so the app can say so.
 */

/** At most this many matches are ranked; enough for 25 pages of the catalogue. */
export const SEARCH_LIMIT = 500;
const MAX_TERMS = 8;
const MAX_LENGTH = 100;

export interface ParsedSearch {
  /** The text as typed, trimmed and shortened, for websearch_to_tsquery and trigrams */
  text: string;
  /** Prefix query for the 'simple' configuration, e.g. `python:* & basic:*` */
  prefixQuery: string;
}

/** Letters and digits of any script; everything else separates words. */
const WORD = /[\p{L}\p{M}\p{N}]+/gu;

export function parseSearch(
  raw: string | undefined | null,
): ParsedSearch | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim().slice(0, MAX_LENGTH);
  const terms = (text.toLowerCase().match(WORD) ?? []).slice(0, MAX_TERMS);
  if (terms.length === 0) return null;
  // Only letters and digits reach to_tsquery, so its syntax can't be injected.
  return { text, prefixQuery: terms.map((t) => `${t}:*`).join(' & ') };
}

export interface SearchMatches {
  /** Matching published course ids, best first */
  ids: string[];
  /** True when nothing matched exactly and these are close spellings */
  fuzzy: boolean;
}

type Db = { $queryRaw<T = unknown>(query: Prisma.Sql): Promise<T> };

export async function searchCourseIds(
  db: Db,
  search: ParsedSearch,
): Promise<SearchMatches> {
  const exact = await db.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    WITH q AS (
      SELECT websearch_to_tsquery('english', ${search.text}) AS en,
             to_tsquery('simple', ${search.prefixQuery}) AS pre
    )
    SELECT c.id
      FROM courses c, q
     WHERE c.status = 'published'
       AND (c.search_vector @@ q.en OR c.search_vector @@ q.pre)
     ORDER BY ts_rank_cd(c.search_vector, q.en || q.pre, 32) DESC, c.created_at DESC
     LIMIT ${SEARCH_LIMIT}`);
  if (exact.length > 0) return { ids: exact.map((r) => r.id), fuzzy: false };

  const close = await db.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT c.id
      FROM courses c
     WHERE c.status = 'published'
       AND (c.title % ${search.text} OR word_similarity(${search.text}, c.title) > 0.45)
     ORDER BY greatest(similarity(c.title, ${search.text}), word_similarity(${search.text}, c.title)) DESC
     LIMIT 50`);
  return { ids: close.map((r) => r.id), fuzzy: close.length > 0 };
}

/** Orders rows by the position of their id in `rankedIds`. */
export function inRankOrder<T extends { id: string }>(
  rows: T[],
  rankedIds: string[],
): T[] {
  const position = new Map(rankedIds.map((id, i) => [id, i]));
  return [...rows].sort(
    (a, b) =>
      (position.get(a.id) ?? Infinity) - (position.get(b.id) ?? Infinity),
  );
}
