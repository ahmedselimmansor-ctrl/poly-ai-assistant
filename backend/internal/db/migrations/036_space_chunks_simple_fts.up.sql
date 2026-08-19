-- 036: fix Arabic retrieval in Spaces full-text search.
--
-- Migration 014 switched the chunk full-text vector to the 'english' config to
-- get English stemming (so "diabetic" matches "diabetes"). But the 'english'
-- text-search config only knows English stop words and the Snowball English
-- stemmer: for Arabic content it strips/normalizes nothing usefully and yields
-- near-ZERO recall — Arabic queries against Arabic chunks return almost nothing.
--
-- The fix is the language-agnostic 'simple' config. 'simple' does no stemming
-- and no stop-word removal — it just lowercases and emits exact tokens. That
-- gives reliable exact-token matching for Arabic (and still works for English),
-- which is the right trade-off for a mixed Arabic/English corpus where the
-- previous behavior silently broke Arabic search entirely.
--
-- This recreates the STORED generated tsvector column for every existing chunk
-- row and rebuilds its GIN index.
--
-- NOTE: 'simple' alone is necessary but not sufficient for Arabic (a bare,
-- undiacritized query still misses a diacritized/tatweel-decorated chunk). The
-- Arabic-normalization layer that closes that gap lives in migration 040, which
-- adds space_normalize_ar() and re-derives this column through it — kept as a
-- SEPARATE migration so it also applies to databases that already ran 036.
--
-- Idempotent: the index is dropped first, the column is dropped IF EXISTS then
-- re-added, and the index is recreated IF NOT EXISTS.

DROP INDEX IF EXISTS space_chunks_tsv_idx;
ALTER TABLE space_chunks DROP COLUMN IF EXISTS tsv;
ALTER TABLE space_chunks ADD COLUMN tsv tsvector
    GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED;
CREATE INDEX IF NOT EXISTS space_chunks_tsv_idx ON space_chunks USING GIN(tsv);
