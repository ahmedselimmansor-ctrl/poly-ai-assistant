-- 043: widen chats.feature_slug CHECK to match backend/internal/features/slugs.go
-- ValidSlugs ('image','video','presentation'). 'presentation' is an accepted
-- feature slug (features.IsValidSlug) and chats.handleCreate forwards it into
-- feature_slug, but 034's constraint only allowed image/video, so a chat-create
-- with feature='presentation' violated chats_feature_slug_valid (SQLSTATE 23514)
-- and returned HTTP 500 instead of being stored. Drop-then-re-add so a restore /
-- schema_migrations reset can't fatal Migrate. Idempotent / tx-wrapped.

ALTER TABLE chats DROP CONSTRAINT IF EXISTS chats_feature_slug_valid;

ALTER TABLE chats
  ADD CONSTRAINT chats_feature_slug_valid CHECK (
    feature_slug IS NULL OR feature_slug IN (
      'image', 'video', 'presentation'
    )
  );
