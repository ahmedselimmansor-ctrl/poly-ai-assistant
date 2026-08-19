-- 042 (down): drop the per-chunk embedding columns added by the up migration.
-- DROP COLUMN IF EXISTS so the rollback is safe to re-run; the untouched tsv
-- generated column and its GIN index are unaffected, so FTS keeps working.

ALTER TABLE space_chunks DROP COLUMN IF EXISTS embedding;
ALTER TABLE space_chunks DROP COLUMN IF EXISTS embed_dim;
ALTER TABLE space_chunks DROP COLUMN IF EXISTS embed_model;
ALTER TABLE space_chunks DROP COLUMN IF EXISTS heading;
