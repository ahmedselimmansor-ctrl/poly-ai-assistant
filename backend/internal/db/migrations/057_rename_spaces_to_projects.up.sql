-- 057: rename the "Spaces" feature to "Projects" everywhere, including the
-- schema. Every statement here is a Postgres RENAME (table/column/index/
-- function), never a copy or a rewrite — Postgres resolves views, generated
-- columns, trigger WHEN clauses and partial-index predicates by OID/attnum,
-- not by name, so a RENAME is an instant catalog update that leaves every
-- dependent object (the chats_touch trigger's `NEW.space_id`, space_chunks.tsv's
-- GENERATED expression calling space_normalize_ar, the chats_space_idx partial
-- index's `WHERE space_id IS NOT NULL` predicate) correctly bound afterward
-- with NO further action needed. No row is touched, no data can be lost.
-- Idempotent is not meaningful here the way IF NOT EXISTS is elsewhere --
-- RENAME has no such guard -- but schema_migrations already prevents a second
-- run, matching every other migration's actual re-run story.

ALTER TABLE spaces       RENAME TO projects;
ALTER TABLE space_files  RENAME TO project_files;
ALTER TABLE space_chunks RENAME TO project_chunks;
ALTER TABLE space_memory RENAME TO project_memory;

ALTER TABLE project_files  RENAME COLUMN space_id TO project_id;
ALTER TABLE project_chunks RENAME COLUMN space_id TO project_id;
ALTER TABLE project_memory RENAME COLUMN space_id TO project_id;
ALTER TABLE chats          RENAME COLUMN space_id TO project_id;

-- Indexes: purely cosmetic (Postgres does not need this for correctness) but
-- done for the same reason the table/column names are -- so \d+ output, the
-- query planner's EXPLAIN, and the next person reading pg_indexes see
-- "project", not a schema that still whispers the old name everywhere but the
-- columns themselves.
ALTER INDEX spaces_user_idx        RENAME TO projects_user_idx;
ALTER INDEX space_files_space_idx  RENAME TO project_files_project_idx;
ALTER INDEX space_chunks_tsv_idx   RENAME TO project_chunks_tsv_idx;
ALTER INDEX space_chunks_space_idx RENAME TO project_chunks_project_idx;
ALTER INDEX space_chunks_file_idx  RENAME TO project_chunks_file_idx;
ALTER INDEX space_memory_space_idx RENAME TO project_memory_project_idx;
ALTER INDEX chats_space_idx        RENAME TO chats_project_idx;

-- space_normalize_ar(text) backs project_chunks.tsv's GENERATED ALWAYS AS
-- expression (migration 040). Nothing in its body is Spaces-specific -- it is
-- generic Arabic diacritic/alef-form normalisation -- but it is named after
-- the table it was written for, so it moves with it.
ALTER FUNCTION space_normalize_ar(text) RENAME TO project_normalize_ar;
