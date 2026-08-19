-- 034: remove the retired "writing", "education", "data-analysis" text features.
--
-- Same shape as 031/029: null out chats still tagged with any of the three
-- slugs (so they fall back to general chats instead of orphaning), drop the
-- per-user feature workspaces + their files, then tighten the CHECK constraint
-- to the remaining canonical CHAT-feature slugs from
-- backend/internal/features/slugs.go ('image', 'video' — presentation/voice
-- have no chat rows and were never in this constraint). Idempotent: re-runnable.
-- Drop the constraint BEFORE re-adding so a schema_migrations reset / restore
-- can't fatal Migrate.

UPDATE chats SET feature_slug = NULL WHERE feature_slug IN ('writing', 'education', 'data-analysis');

DELETE FROM feature_files WHERE slug IN ('writing', 'education', 'data-analysis');
DELETE FROM features WHERE slug IN ('writing', 'education', 'data-analysis');

ALTER TABLE chats DROP CONSTRAINT IF EXISTS chats_feature_slug_valid;

ALTER TABLE chats
  ADD CONSTRAINT chats_feature_slug_valid CHECK (
    feature_slug IS NULL OR feature_slug IN (
      'image', 'video'
    )
  );
