-- 047 (ADM-2): repair the two missing user foreign keys that leak encrypted
-- tokens for deleted users.
--
-- remote_connectors.user_id and oauth_states.user_id were declared as bare
-- `UUID NOT NULL` with NO REFERENCES clause (see 019_remote_connectors.up.sql
-- and 018_oauth_states.up.sql). Because there is no FK, the hard-delete purge
-- in DeleteUser never cascades to these tables, so AES-GCM ciphertext
-- (access_token / refresh_token / client_secret) is retained forever keyed to
-- a now-dangling user UUID — a GDPR-erasure + security hole.
--
-- Adding an ON DELETE CASCADE FK makes the EXISTING hard-delete cascade sweep
-- these rows, immediately closing the leak. This is additive and reversible
-- (DROP CONSTRAINT). No main-app read path depends on these rows being
-- orphaned; the app only ever reads them scoped to a live user_id.
--
-- MANDATORY pre-clean: ADD CONSTRAINT validates every existing row, so any row
-- already pointing at a nonexistent user would ABORT the ALTER. We first delete
-- exactly those already-orphaned rows (rows whose user_id has no matching
-- users row). This removes only data that is already unreachable/leaked, never
-- a row belonging to a live user. Runs in the same transaction as the ALTER
-- (the runner wraps each *.up.sql in one tx), so clean + constrain commit
-- atomically.
--
-- Guarded with an existence check so re-running is a no-op (the runner already
-- skips applied files, but this keeps the SQL itself idempotent).

-- Pre-clean orphaned remote_connectors rows (already-leaked, unreachable).
DELETE FROM remote_connectors r
 WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id = r.user_id);

-- Pre-clean orphaned oauth_states rows.
DELETE FROM oauth_states o
 WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id = o.user_id);

-- Add the cascading FK on remote_connectors.user_id (idempotent).
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'remote_connectors_user_fk'
    ) THEN
        ALTER TABLE remote_connectors
            ADD CONSTRAINT remote_connectors_user_fk
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
    END IF;
END $$;

-- Add the cascading FK on oauth_states.user_id (idempotent).
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'oauth_states_user_fk'
    ) THEN
        ALTER TABLE oauth_states
            ADD CONSTRAINT oauth_states_user_fk
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
    END IF;
END $$;
