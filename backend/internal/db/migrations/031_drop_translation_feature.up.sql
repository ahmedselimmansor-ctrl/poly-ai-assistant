-- 031: remove the retired "translation" (Translation & Languages) feature.
--
-- Same shape as 029: null out chats still tagged 'translation' (so they fall
-- back to general chats instead of orphaning), drop the per-user feature
-- workspaces + their files, then tighten the CHECK constraint to the remaining
-- canonical CHAT-feature slugs from backend/internal/features/slugs.go.
-- Idempotent: re-runnable. Drop the constraint BEFORE re-adding so a
-- schema_migrations reset / restore can't fatal Migrate.

UPDATE chats SET feature_slug = NULL WHERE feature_slug = 'translation';

DELETE FROM feature_files WHERE slug = 'translation';
DELETE FROM features WHERE slug = 'translation';

ALTER TABLE chats DROP CONSTRAINT IF EXISTS chats_feature_slug_valid;

ALTER TABLE chats
  ADD CONSTRAINT chats_feature_slug_valid CHECK (
    feature_slug IS NULL OR feature_slug IN (
      'education', 'writing',
      'data-analysis', 'image', 'video'
    )
  );
