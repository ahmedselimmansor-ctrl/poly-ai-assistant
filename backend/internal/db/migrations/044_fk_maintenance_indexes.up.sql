-- 044: index the two remaining ON DELETE SET NULL foreign keys.
--
-- A 60-agent infra/DB audit found the schema is otherwise well-indexed (nearly
-- every FK/user_id column already has a covering composite index). The only real
-- gaps are two nullable FKs declared REFERENCES users(id) ON DELETE SET NULL that
-- have NO index on the referencing column:
--   - shares.user_id      (022_shares)
--   - audit_log.actor_id  (009_audit_log — indexes exist on target_id + action,
--                          but not actor_id)
--
-- Without these, deleting a user makes Postgres SEQUENTIALLY SCAN each table to
-- SET NULL the references (FK maintenance), and any "activity by actor" /
-- "shares owned by user" lookup is also a seq scan. Partial (WHERE ... NOT NULL)
-- because most audit rows have a NULL actor (unauthenticated auth.* bootstrap
-- writes) and anonymous shares have a NULL owner — the partial index stays small.
--
-- Plain CREATE INDEX (not CONCURRENTLY) to match the house convention (see 036/
-- 040/041): the embedded runner applies each *.up.sql at pod boot under an
-- advisory lock, and both tables are small, so the brief lock is acceptable.
-- IF NOT EXISTS keeps it idempotent/re-runnable like every other migration here.

CREATE INDEX IF NOT EXISTS shares_user_id_idx
    ON shares(user_id)
    WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS audit_log_actor_idx
    ON audit_log(actor_id, created_at DESC)
    WHERE actor_id IS NOT NULL;
