-- 046 (ADM-3, partial): add a dedicated free-text note column to usage_ledger.
--
-- Admin credit grants/deducts currently smuggle their human-readable reason
-- into the `model` column, which corrupts byModel analytics. This adds a proper
-- place for that note. The column is nullable with no default (existing rows
-- read as NULL), so it is a pure additive no-op for the running app until the
-- analytics/GrantCredits code starts writing to it in a later phase.
--
-- Idempotent via ADD COLUMN IF NOT EXISTS.

ALTER TABLE usage_ledger ADD COLUMN IF NOT EXISTS note TEXT;
