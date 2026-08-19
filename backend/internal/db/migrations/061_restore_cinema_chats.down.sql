-- Structural rollback. Drops cinema_chats again and narrows the chats
-- feature_slug CHECK back to what migration 060 left, minus cinema.
--
-- This DESTROYS any films created since 061 ran. That is the same trade 055
-- made and it is deliberate: leaving an orphaned table no code reads is worse
-- than an honest drop, and a down migration that silently keeps data would make
-- the up/down pair non-symmetric.

DROP TABLE IF EXISTS cinema_chats;

UPDATE chats SET feature_slug = NULL WHERE feature_slug = 'cinema';

ALTER TABLE chats DROP CONSTRAINT IF EXISTS chats_feature_slug_valid;

ALTER TABLE chats
  ADD CONSTRAINT chats_feature_slug_valid CHECK (
    feature_slug IS NULL OR feature_slug IN (
      'image', 'presentation'
    )
  );
