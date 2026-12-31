-- Course search (platform checklist part 4): Postgres full-text search with ranking, a
-- trigram index for typo-tolerant matching, and indexes for the catalogue's filters.

-- Trigram matching ("pyhton" finds "Python"). Available on all major managed Postgres services.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- search_vector was a text column that nothing ever wrote; it becomes a real tsvector.
ALTER TABLE "courses" ALTER COLUMN "search_vector" SET DATA TYPE tsvector USING NULL;

-- English words are stemmed ("learning" matches "learn"); the 'simple' copy keeps words as
-- written, which is what Amharic, Afaan Oromo and Tigrinya need (Postgres has no stemmer for
-- them). Weights: title A, tags B, learning objectives C, description D.
CREATE OR REPLACE FUNCTION courses_search_vector_refresh() RETURNS trigger AS $$
BEGIN
  NEW.search_vector :=
    setweight(to_tsvector('english', coalesce(NEW.title, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(NEW.title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(array_to_string(NEW.tags, ' '), '')), 'B') ||
    setweight(to_tsvector('simple', coalesce(array_to_string(NEW.tags, ' '), '')), 'B') ||
    setweight(to_tsvector('english', coalesce(array_to_string(NEW.learning_objectives, ' '), '')), 'C') ||
    setweight(to_tsvector('simple', coalesce(array_to_string(NEW.learning_objectives, ' '), '')), 'C') ||
    setweight(to_tsvector('english', coalesce(NEW.description, '')), 'D') ||
    setweight(to_tsvector('simple', coalesce(NEW.description, '')), 'D');
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

CREATE TRIGGER courses_search_vector_refresh
  BEFORE INSERT OR UPDATE OF title, description, tags, learning_objectives
  ON "courses"
  FOR EACH ROW EXECUTE FUNCTION courses_search_vector_refresh();

-- Fill it for the courses that already exist.
UPDATE "courses" SET "title" = "title";

-- CreateIndex
CREATE INDEX "courses_status_created_at_idx" ON "courses"("status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "courses_category_id_idx" ON "courses"("category_id");

-- CreateIndex
CREATE INDEX "courses_instructor_id_idx" ON "courses"("instructor_id");

-- CreateIndex
CREATE INDEX "courses_search_vector_idx" ON "courses" USING GIN ("search_vector");

-- CreateIndex
CREATE INDEX "courses_title_trgm_idx" ON "courses" USING GIN ("title" gin_trgm_ops);
