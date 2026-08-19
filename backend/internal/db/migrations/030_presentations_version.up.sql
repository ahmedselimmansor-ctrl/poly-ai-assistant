-- Optimistic-locking version counter for decks. Bumped on every save; the
-- update handler can refuse a write whose base version is stale (409) so a
-- second tab or a regenerate can't silently clobber newer slides.
ALTER TABLE presentations ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 0;
