-- 040: Arabic normalization for Spaces full-text search (index + query parity).
--
-- Migration 036 moved the chunk tsvector to the language-agnostic 'simple'
-- config, which fixed the catastrophic 'english'-stemmer recall loss on Arabic.
-- But 'simple' only Unicode-lowercases and emits exact codepoint tokens, so the
-- bare/undiacritized form a user typically types ("محمد") still fails to match a
-- diacritized, tatweel-decorated, or differently-spelled chunk ("مُحَمَّد",
-- "محـمد"). To get usable Arabic recall we canonicalize the text on BOTH the
-- index side (here) and the query side (spaces.go) via space_normalize_ar(),
-- which:
--   * strips combining tashkeel/diacritics U+064B..U+0652 and superscript-alef
--     U+0670,
--   * removes tatweel/kashida U+0640,
--   * folds alef variants أ/إ/آ -> ا, alef-maqsura ى -> ي, taa-marbuta ة -> ه,
--     and the hamza carriers ؤ -> و, ئ -> ي.
--
-- This is a SEPARATE migration from 036 (not an edit of it) on purpose: 036 has
-- already been applied to existing databases, and the migration runner records
-- each filename and never re-runs it. A new file is the only way the function +
-- re-normalized column reach a database that already ran 036, while still
-- applying cleanly to a fresh database that runs 036 then 040 in order.
--
-- MUST stay in sync with spaces.go, whose Context query uses
--   websearch_to_tsquery('simple', space_normalize_ar($N))
-- against this column — the SAME normalization MUST be applied symmetrically on
-- the query side or recall collapses.
--
-- The function MUST be IMMUTABLE because it is used inside a STORED generated
-- column; translate() and regexp_replace() are themselves immutable, so a plain
-- SQL function qualifies.
--
-- Idempotent: the function is CREATE OR REPLACE, the index is dropped first, the
-- column is dropped IF EXISTS then re-added (which re-derives tsv for every
-- existing chunk row, re-normalizing the whole corpus), and the index is
-- recreated IF NOT EXISTS.

CREATE OR REPLACE FUNCTION space_normalize_ar(txt text)
RETURNS text
LANGUAGE sql
IMMUTABLE
STRICT
AS $$
    SELECT translate(
        -- strip tashkeel/diacritics (U+064B..U+0652), superscript alef (U+0670)
        -- and tatweel/kashida (U+0640)
        regexp_replace(txt, '[ً-ْٰـ]', '', 'g'),
        -- fold alef forms, alef-maqsura, taa-marbuta and hamza carriers
        E'أإآىةؤئ',
        E'ااايهوي'
    );
$$;

DROP INDEX IF EXISTS space_chunks_tsv_idx;
ALTER TABLE space_chunks DROP COLUMN IF EXISTS tsv;
ALTER TABLE space_chunks ADD COLUMN tsv tsvector
    GENERATED ALWAYS AS (to_tsvector('simple', space_normalize_ar(content))) STORED;
CREATE INDEX IF NOT EXISTS space_chunks_tsv_idx ON space_chunks USING GIN(tsv);
