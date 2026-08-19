-- Structural rollback only. The data DROPped by the .up migration is gone
-- permanently -- this recreates an EMPTY table with the original schema
-- (migration 037), it does not restore any user's chats or films.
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
