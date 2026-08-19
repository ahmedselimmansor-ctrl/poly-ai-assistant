-- 049 (ADM-12): read-perf indexes the admin aggregates need.
--
-- Every admin Usage/Overview credit query filters usage_ledger by created_at
-- ALONE, but the only usage_ledger index (021) leads with user_id
-- (user_id, created_at DESC), so a created_at-only filter can't use it and
-- seq-scans the fastest-growing table (Overview fires ~3 such scans per load).
-- The other admin surfaces (media, jobs, decks, shares, payments) filter by a
-- status/kind/phase + created_at that likewise has no covering index.
--
-- All indexes are additive and reversible (DROP INDEX). They touch NO read or
-- write path of the main app: the app's per-user hot paths keep using their
-- existing (user_id, created_at DESC) indexes; these new indexes only add a few
-- more B-trees per INSERT on append-mostly tables.
--
-- Plain CREATE INDEX (NOT CONCURRENTLY) is REQUIRED here: the migration runner
-- (db.go Migrate) wraps each *.up.sql in a single transaction, and CREATE INDEX
-- CONCURRENTLY errors inside a transaction. The tables are still small, so the
-- brief lock is acceptable — this matches the house precedent in migration 044
-- (which also chose plain CREATE INDEX for exactly this reason). IF NOT EXISTS
-- keeps every statement idempotent.

-- usage_ledger: created_at-only credit aggregates (the biggest win).
CREATE INDEX IF NOT EXISTS usage_ledger_created_at_idx
    ON usage_ledger(created_at DESC);

-- media_assets: recent-media listing and kind/status filtered content views.
CREATE INDEX IF NOT EXISTS media_assets_created_at_idx
    ON media_assets(created_at DESC);
CREATE INDEX IF NOT EXISTS media_assets_kind_status_created_idx
    ON media_assets(kind, status, created_at DESC);

-- agent_runs: status-filtered job/stuck-run views.
CREATE INDEX IF NOT EXISTS agent_runs_status_created_idx
    ON agent_runs(status, created_at DESC);

-- deck_jobs: phase-filtered job views + a partial index for in-flight jobs
-- (the stuck-job triage query filters exactly on non-terminal phases).
CREATE INDEX IF NOT EXISTS deck_jobs_phase_created_idx
    ON deck_jobs(phase, created_at DESC);
CREATE INDEX IF NOT EXISTS deck_jobs_active_created_idx
    ON deck_jobs(created_at DESC)
    WHERE phase NOT IN ('done', 'failed');

-- shares: recent-shares listing.
CREATE INDEX IF NOT EXISTS shares_created_at_idx
    ON shares(created_at DESC);

-- payments: status + created_at (the existing 001 index is on status alone;
-- this composite additionally serves status-filtered, date-ordered revenue
-- queries without a sort).
CREATE INDEX IF NOT EXISTS payments_status_created_idx
    ON payments(status, created_at DESC);
