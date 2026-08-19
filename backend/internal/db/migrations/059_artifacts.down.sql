-- Revert 059: drop the artifacts tables.
-- (The embedded runner is forward-only and never executes *.down.sql; this file
-- exists for manual rollback / parity with the earlier numbered migrations.)
--
-- Destructive: every stored artifact and its whole revision history goes with
-- it. artifact_versions first so the FK doesn't force a CASCADE.
--
-- touch_updated_at() is NOT dropped — it is the shared helper from 001_init and
-- other tables still depend on it. The trigger goes with its table.
DROP TABLE IF EXISTS artifact_versions;
DROP TABLE IF EXISTS artifacts;
