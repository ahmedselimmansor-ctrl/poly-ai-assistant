-- Revert 054: drop the keyset covering index.
-- (The embedded runner is forward-only and never executes *.down.sql; this file
-- exists for manual rollback / parity with the earlier numbered migrations.)
--
-- Purely a performance object: handleList's query is correct without it, just
-- slower (Postgres falls back to presentations_user_idx and sorts the id
-- tiebreak itself). Safe to drop under any backend version.
DROP INDEX IF EXISTS presentations_user_updated_id_idx;
