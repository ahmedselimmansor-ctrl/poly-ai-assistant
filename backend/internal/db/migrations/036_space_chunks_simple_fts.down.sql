-- 036 (down): revert the Spaces chunk full-text vector from the language-agnostic
-- 'simple' config back to the 'english' config used by migration 014.
--
-- NOTE: reverting reintroduces the Arabic-retrieval bug (the 'english' config has
-- near-zero recall on Arabic content); only roll back if you also revert the
-- matching 'simple' -> 'english' change in spaces.go.
--
-- Idempotent: the index is dropped first, the column is dropped IF EXISTS then
-- re-added, and the index is recreated IF NOT EXISTS.

DROP INDEX IF EXISTS space_chunks_tsv_idx;
ALTER TABLE space_chunks DROP COLUMN IF EXISTS tsv;
ALTER TABLE space_chunks ADD COLUMN tsv tsvector
    GENERATED ALWAYS AS (to_tsvector('english', content)) STORED;
CREATE INDEX IF NOT EXISTS space_chunks_tsv_idx ON space_chunks USING GIN(tsv);
