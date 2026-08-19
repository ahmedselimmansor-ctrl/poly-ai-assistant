-- Cinema Studio conversation persistence. Each row is one saved chat (the whole
-- Turn[] transcript — text turns + movie turns with their screenplay + the
-- durable /api/media/<id> asset URLs — stored as a single JSONB blob, owned by
-- the user). The frontend generates the id (UUID) and upserts via PUT, so a
-- refresh or "open from History" restores the conversation + its films.
CREATE TABLE IF NOT EXISTS cinema_chats (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title      TEXT NOT NULL DEFAULT '',
    messages   JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- NOTE: the 300-char title cap and the 4 MiB messages-blob cap are enforced at
-- the APP layer (cinema.go handleSave). They are deliberately NOT added as DB
-- CHECK constraints here: migration 037 is already applied in prod, so editing
-- it is a no-op there — adding the constraints in-place would only diverge a
-- fresh DB from prod. If DB-level enforcement is ever wanted, add it as a NEW
-- migration via ALTER TABLE ... ADD CONSTRAINT ... NOT VALID.

-- The History list is "this user's chats, newest first".
CREATE INDEX IF NOT EXISTS cinema_chats_user_updated_idx
    ON cinema_chats (user_id, updated_at DESC);
