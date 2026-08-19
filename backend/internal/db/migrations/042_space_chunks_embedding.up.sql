-- 042: Per-chunk embedding columns for Spaces semantic retrieval.
--
-- Adds dense-vector storage alongside the existing 'simple'/Arabic-normalized
-- tsvector FTS (migrations 036/040). Retrieval can now blend lexical (tsv) and
-- semantic (embedding) signals; this migration only provisions storage, it does
-- NOT backfill — embeddings are written by the upload/ingest path going forward.
--
-- Columns:
--   embedding   real[]   — the dense vector (text-embedding-v4, 1024 dims).
--   embed_dim   smallint — vector length actually stored (e.g. 1024), so a future
--                          model/dimension change is self-describing per row.
--   embed_model text     — model id that produced the vector (provenance; lets a
--                          re-embed pass find/replace rows from an older model).
--   heading     text     — structure-aware breadcrumb for the chunk (e.g.
--                          "Intro > Setup"), surfaced in retrieval results.
--
-- Native float4 array (real[]) ON PURPOSE — NO pgvector / NO CREATE EXTENSION:
-- the deploy target cannot assume the pgvector extension is installed, and the
-- corpus is small enough that exact cosine over real[] in SQL/app code is fine.
-- (If pgvector is ever adopted, a later migration can add a vector column and
-- copy from here.)
--
-- All four columns are NULLABLE with no default: existing rows keep working and
-- stay FTS-searchable via the untouched tsv generated column + its GIN index
-- (NOT modified here) until a re-embed backfill fills them in. Callers MUST treat
-- a NULL embedding as "lexical-only, no semantic vector yet" and fail open.
--
-- Append-only / never-edit rationale: a chunk's text is immutable once ingested
-- (re-ingest creates new rows and drops the old file's rows via ON DELETE
-- CASCADE), so an embedding, once computed for a given (content, model), never
-- needs in-place mutation — only whole-row replacement on re-ingest or re-embed.
-- This keeps the vector trivially consistent with content without triggers.
--
-- Idempotent: ADD COLUMN IF NOT EXISTS so re-running is a no-op. The runner wraps
-- this file in a transaction.

ALTER TABLE space_chunks ADD COLUMN IF NOT EXISTS embedding real[];
ALTER TABLE space_chunks ADD COLUMN IF NOT EXISTS embed_dim smallint;
ALTER TABLE space_chunks ADD COLUMN IF NOT EXISTS embed_model text;
ALTER TABLE space_chunks ADD COLUMN IF NOT EXISTS heading text;
