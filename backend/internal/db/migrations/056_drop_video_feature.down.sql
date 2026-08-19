-- Structural rollback only. The data DELETEd by the .up migration -- the
-- "video" feature workspace rows, their uploaded files, and the tag on any
-- chat that was created under it -- is gone permanently. This only widens the
-- CHECK constraint back so a slug of "video" is legal again; it does not
-- restore any user's instructions, files, or chat tagging.
ALTER TABLE chats DROP CONSTRAINT IF EXISTS chats_feature_slug_valid;

ALTER TABLE chats
  ADD CONSTRAINT chats_feature_slug_valid CHECK (
    feature_slug IS NULL OR feature_slug IN (
      'image', 'video', 'presentation'
    )
  );
