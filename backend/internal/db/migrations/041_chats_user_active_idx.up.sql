-- The hottest query in the app is the sidebar/History list (chats.go ~126-150),
-- run on essentially every page load in four variants, all of which share the
-- shape:  WHERE user_id = $1 AND deleted_at IS NULL [AND space_id.. / AND
-- feature_slug..]  ORDER BY updated_at DESC LIMIT 200.
--
-- The only matching index today is chats_user_idx (001_init.up.sql):
--     CREATE INDEX chats_user_idx ON chats(user_id, updated_at DESC);
-- It is NOT partial, so it indexes soft-deleted rows too. Postgres must walk
-- those entries and re-check `deleted_at IS NULL` as a residual predicate; for
-- users who have deleted many chats this inflates the scan.
--
-- Add a partial index mirroring the live-row filter. It is strictly smaller
-- (excludes soft-deleted rows), already ordered for the LIMIT 200, and the
-- planner will pick it for all four list variants. Pure read optimization —
-- behavior-preserving (returns identical rows). Plain CREATE INDEX (not
-- CONCURRENTLY) because the migration runner wraps each file in a transaction.
--
-- chats_user_idx is intentionally KEPT: single-chat lookups by id still use it
-- and dropping it is not required for this win.
CREATE INDEX IF NOT EXISTS chats_user_active_idx
    ON chats (user_id, updated_at DESC)
    WHERE deleted_at IS NULL;
