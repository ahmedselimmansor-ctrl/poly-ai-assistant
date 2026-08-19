-- 056: retire the "video" feature workspace (backend/internal/features/slugs.go
-- ValidSlugs no longer lists it — video generation itself was removed from the
-- product, and the per-user "Video" chat workspace that sat beside Image and
-- Presentation went with it). Same shape as 034/031/029/010/009: null out chats
-- still tagged "video" (so they fall back to general chats instead of orphaning
-- or violating the tightened CHECK below), drop the per-user feature workspace
-- rows + their uploaded files, then tighten the CHECK constraint 043 widened.
-- This DESTROYS any instructions/files a user had saved in that workspace —
-- deliberate, at the product owner's explicit direction, same as 055's cinema_chats
-- drop. Drop-then-re-add so a schema_migrations reset / restore can't fatal
-- Migrate. Idempotent / re-runnable.

UPDATE chats SET feature_slug = NULL WHERE feature_slug = 'video';

DELETE FROM feature_files WHERE slug = 'video';
DELETE FROM features WHERE slug = 'video';

ALTER TABLE chats DROP CONSTRAINT IF EXISTS chats_feature_slug_valid;

ALTER TABLE chats
  ADD CONSTRAINT chats_feature_slug_valid CHECK (
    feature_slug IS NULL OR feature_slug IN (
      'image', 'presentation'
    )
  );
