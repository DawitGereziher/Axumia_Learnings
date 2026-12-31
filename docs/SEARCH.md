# Course search

`GET /api/courses?search=…` (web catalogue, mobile Explore). Code: `backend/src/courses/course-search.ts`;
database objects: migration `20261227000000_course_search`.

## How a search works

1. The text is cut to 100 characters and 8 words. Words are runs of letters, marks and digits in any script, so
   Ge'ez letters (Amharic, Tigrinya) and Latin letters (English, Afaan Oromo) both count; everything else separates
   words, which also means no query syntax can be injected.
2. A published course matches when its search document matches either query:
   - **English**, with stemming and web-search syntax (`websearch_to_tsquery('english', …)`): "learning" finds
     "Learn", `"exact phrase"` and `-word` work;
   - **every word as typed, as a prefix** (`'simple'` configuration, `word:*`): Amharic, Afaan Oromo and Tigrinya
     words, which Postgres has no stemmer for, and unfinished words while someone types ("prog" finds "programming").
3. Matches are ranked with `ts_rank_cd`: the title counts most, then tags, then learning objectives, then the
   description. Up to 500 matches are ranked.
4. When nothing matches, titles spelled almost the same are found with trigrams (`pg_trgm`), and the answer says
   `"fuzzy": true`; the web catalogue then says "No exact matches for … These courses have similar names."
5. The other filters (category, level, language, price, rating) apply as before. With a search and no `sort`, results
   come best match first; with a `sort`, that order wins. The web catalogue shows **Best match** while searching.

## The search document

`courses.search_vector` (a `tsvector`) is filled by the trigger `courses_search_vector_refresh` whenever a course is
created or its title, description, tags or learning objectives change. The app never writes it. Each field is
indexed twice, English-stemmed and as written:

| Field | Weight |
|---|---|
| title | A |
| tags | B |
| learning objectives | C |
| description | D |

Indexes: GIN on `search_vector`, GIN trigram on `title`, and B-tree indexes for the catalogue's usual filters
(`status` with `created_at`, `category_id`, `instructor_id`).

## Database requirements

- `pg_trgm` (created by the migration; available on all major managed Postgres services).
- A UTF-8 database with a UTF-8 `LC_CTYPE` (the default on managed services and in the official images), so the
  text-search parser treats Ge'ez letters as letters.

## Not built yet

- Search inside lesson titles, instructor names and categories (they're not in the document yet).
- Search suggestions as you type, and search analytics (what people look for and don't find).
