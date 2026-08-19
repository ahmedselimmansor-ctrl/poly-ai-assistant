-- Revert 044: drop the two FK-maintenance indexes.
-- (The embedded runner is forward-only and never executes *.down.sql; this file
-- exists for manual rollback / parity with the earlier numbered migrations.)
DROP INDEX IF EXISTS audit_log_actor_idx;
DROP INDEX IF EXISTS shares_user_id_idx;
