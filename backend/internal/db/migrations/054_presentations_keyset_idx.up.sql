-- 054: cover the deck list's keyset sort.
--
-- handleList pages with ORDER BY updated_at DESC, id DESC and a
-- (updated_at, id) < (cursor) predicate. The id tiebreak is what makes the sort
-- TOTAL — without it two decks saved in the same millisecond can straddle a page
-- boundary and be returned twice or skipped entirely. But the only index on this
-- table is presentations_user_idx (user_id, updated_at DESC) from migration 026,
-- which stops one column short: Postgres can seek on (user_id, updated_at) and
-- must then sort the ties by id itself.
--
-- Plain CREATE INDEX, NOT CONCURRENTLY. This is required, not preferred: the
-- migration runner wraps every file in a transaction (internal/db/db.go), and
-- CREATE INDEX CONCURRENTLY cannot run inside one. Migrations 041, 044 and 049
-- record the same constraint.
--
-- The cost of that: a plain build takes a SHARE lock on presentations, which
-- blocks WRITES (deck saves) — reads are unaffected — until it completes. That
-- is milliseconds on a table of this size and is why the house convention is
-- acceptable here. It would NOT be acceptable on a table of tens of millions of
-- rows; if presentations ever gets there, this index must be rebuilt manually
-- with CONCURRENTLY, outside the runner.
--
-- Migrations run at backend startup (main.go), so this executes during a rollout
-- while the OLD pods are still serving. A blocked write surfaces as a slow save,
-- not an error.
--
-- Idempotent via IF NOT EXISTS.

CREATE INDEX IF NOT EXISTS presentations_user_updated_id_idx
    ON presentations (user_id, updated_at DESC, id DESC);
