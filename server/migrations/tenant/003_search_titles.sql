-- Full-text search over topic titles and sections (ТЗ п. 4.1.5), alongside post bodies.
-- Same approach as posts.search_tsv: a generated tsvector column kept up to date by
-- PostgreSQL itself, plus a GIN index so `@@` doesn't scan the whole table.
ALTER TABLE topics
  ADD COLUMN search_tsv TSVECTOR GENERATED ALWAYS AS (to_tsvector('simple', title)) STORED;
CREATE INDEX topics_search_idx ON topics USING GIN (search_tsv);

ALTER TABLE sections
  ADD COLUMN search_tsv TSVECTOR
  GENERATED ALWAYS AS (to_tsvector('simple', title || ' ' || coalesce(description, ''))) STORED;
CREATE INDEX sections_search_idx ON sections USING GIN (search_tsv);
