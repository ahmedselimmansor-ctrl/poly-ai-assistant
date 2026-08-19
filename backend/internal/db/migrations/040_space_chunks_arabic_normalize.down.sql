-- 040 (down): drop the Arabic normalization and revert the chunk tsvector to the
-- plain 'simple' config from migration 036.
--
-- NOTE: rolling back reintroduces the Arabic recall gap (diacritized/tatweel/
-- alef-variant chunks stop matching the bare query form); only roll back if you
-- also revert the matching space_normalize_ar() call on the query side in
-- spaces.go. The column is dropped before the function so the generated-column
-- dependency is gone and DROP FUNCTION succeeds.
--
-- Idempotent: index dropped first, column dropped IF EXISTS then re-added with
-- the plain expression, function dropped IF EXISTS, index recreated IF NOT EXISTS.

DROP INDEX IF EXISTS space_chunks_tsv_idx;
ALTER TABLE space_chunks DROP COLUMN IF EXISTS tsv;
DROP FUNCTION IF EXISTS space_normalize_ar(text);
ALTER TABLE space_chunks ADD COLUMN tsv tsvector
    GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED;
CREATE INDEX IF NOT EXISTS space_chunks_tsv_idx ON space_chunks USING GIN(tsv);
