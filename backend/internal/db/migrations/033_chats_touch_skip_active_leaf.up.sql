-- 033: don't bump a chat's updated_at (its sidebar recency) when the ONLY change
-- is active_leaf_id. Switching between message versions with the < N/M > branch
-- switcher re-points active_leaf_id but is a VIEW operation, not new activity, so
-- it must not yank the conversation to the top of the history list (Claude does
-- not reorder history when you flip versions).
--
-- The shared touch_updated_at() trigger fires BEFORE UPDATE and unconditionally
-- stamps updated_at = now(). We replace ONLY the chats trigger with a WHEN-guarded
-- one that fires for every real change EXCEPT an active_leaf_id-only flip. Every
-- existing write still bumps recency:
--   • rename / model / mode (handleUpdate) → a content column IS DISTINCT → fires.
--   • soft-delete (handleDelete) → deleted_at IS DISTINCT → fires.
--   • new message (handleAppendMessage) advances active_leaf_id AND sets
--     updated_at = now() explicitly in the same statement, so recency still bumps
--     via that explicit SET even though this trigger no longer fires for it.
--   • branch switch (handleSetActiveLeaf) sets active_leaf_id only → trigger does
--     not fire and updated_at is untouched → no recency change. (intended)
-- Idempotent: CREATE OR REPLACE on the function, DROP IF EXISTS + recreate the trigger.

DROP TRIGGER IF EXISTS chats_touch ON chats;
CREATE TRIGGER chats_touch BEFORE UPDATE ON chats FOR EACH ROW
  WHEN (
    NEW.active_leaf_id IS NOT DISTINCT FROM OLD.active_leaf_id
    OR NEW.title        IS DISTINCT FROM OLD.title
    OR NEW.model        IS DISTINCT FROM OLD.model
    OR NEW.mode         IS DISTINCT FROM OLD.mode
    OR NEW.feature_slug IS DISTINCT FROM OLD.feature_slug
    OR NEW.space_id     IS DISTINCT FROM OLD.space_id
    OR NEW.deleted_at   IS DISTINCT FROM OLD.deleted_at
  )
  EXECUTE FUNCTION touch_updated_at();
