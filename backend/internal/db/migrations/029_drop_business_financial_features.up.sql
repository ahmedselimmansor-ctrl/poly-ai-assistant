-- 029: remove the retired "business" and "financial" feature verticals.
--
-- Same shape as 009/010: null out chats still tagged with either slug (so they
-- fall back to general chats instead of orphaning), drop the per-user feature
-- workspaces + their files, then tighten the CHECK constraint to the remaining
-- canonical CHAT-feature slugs from backend/internal/features/slugs.go.
-- (presentation/voice are deck/voice features with no chat rows, so they were
-- never in this constraint — see 017.) Idempotent: re-runnable.
--
-- Drop the constraint BEFORE re-adding (like 009/010/017) so a schema_migrations
-- reset / restore can't fatal Migrate, and the NULL-update above is always
-- permitted (the CHECK allows NULL under any prior version of the constraint).

UPDATE chats SET feature_slug = NULL WHERE feature_slug IN ('business', 'financial');

DELETE FROM feature_files WHERE slug IN ('business', 'financial');
DELETE FROM features WHERE slug IN ('business', 'financial');

ALTER TABLE chats DROP CONSTRAINT IF EXISTS chats_feature_slug_valid;

ALTER TABLE chats
  ADD CONSTRAINT chats_feature_slug_valid CHECK (
    feature_slug IS NULL OR feature_slug IN (
      'education', 'writing', 'translation',
      'data-analysis', 'image', 'video'
    )
  );
