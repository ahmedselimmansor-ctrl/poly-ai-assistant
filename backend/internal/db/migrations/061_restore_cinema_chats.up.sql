-- 061: recreate cinema_chats for the restored Cinema Studio.
--
-- Migration 055 DROPped this table when Cinema Studio was removed from the
-- product. The schema below is migration 037's, copied from 055's own .down.sql
-- so the two cannot drift.
--
-- WHAT THIS DOES NOT DO: restore anyone's data. 055 dropped real conversations
-- and films and that data is gone permanently. This creates an EMPTY table.
-- Every user who had a film history before 30 July 2026 comes back to nothing,
-- and there is no recovery path, because the Cloud SQL instance that held the
-- backups was itself deleted. Anyone reading this while wondering where the old
-- films went: they are not recoverable.
--
-- IF NOT EXISTS throughout so a database that never ran 055 (a fresh install)
-- is unaffected, and so this is re-runnable.

CREATE TABLE IF NOT EXISTS cinema_chats (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title      TEXT NOT NULL DEFAULT '',
    messages   JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS cinema_chats_user_updated_idx
    ON cinema_chats (user_id, updated_at DESC);

-- Widen the chats.feature_slug CHECK so a chat can be tagged "cinema" again.
-- Migration 060 narrowed it to presentation-only when image generation went;
-- image came back in the same change as Cinema, so both are listed here.
ALTER TABLE chats DROP CONSTRAINT IF EXISTS chats_feature_slug_valid;

ALTER TABLE chats
  ADD CONSTRAINT chats_feature_slug_valid CHECK (
    feature_slug IS NULL OR feature_slug IN (
      'image', 'presentation', 'cinema'
    )
  );
