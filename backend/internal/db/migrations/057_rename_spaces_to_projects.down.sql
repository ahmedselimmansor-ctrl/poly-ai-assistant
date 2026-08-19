-- Exact structural reverse. Every .up statement was a RENAME, so every
-- statement here is too -- this is a true, lossless rollback, unlike most
-- .down files in this directory: no data was created or destroyed by the .up
-- migration, only names, so reversing the names fully reverses it.

ALTER FUNCTION project_normalize_ar(text) RENAME TO space_normalize_ar;

ALTER INDEX projects_user_idx             RENAME TO spaces_user_idx;
ALTER INDEX project_files_project_idx     RENAME TO space_files_space_idx;
ALTER INDEX project_chunks_tsv_idx        RENAME TO space_chunks_tsv_idx;
ALTER INDEX project_chunks_project_idx    RENAME TO space_chunks_space_idx;
ALTER INDEX project_chunks_file_idx       RENAME TO space_chunks_file_idx;
ALTER INDEX project_memory_project_idx    RENAME TO space_memory_space_idx;
ALTER INDEX chats_project_idx             RENAME TO chats_space_idx;

ALTER TABLE project_files  RENAME COLUMN project_id TO space_id;
ALTER TABLE project_chunks RENAME COLUMN project_id TO space_id;
ALTER TABLE project_memory RENAME COLUMN project_id TO space_id;
ALTER TABLE chats          RENAME COLUMN project_id TO space_id;

ALTER TABLE projects       RENAME TO spaces;
ALTER TABLE project_files  RENAME TO space_files;
ALTER TABLE project_chunks RENAME TO space_chunks;
ALTER TABLE project_memory RENAME TO space_memory;
