-- Revert 052: drop the authored-language column.
-- (The embedded runner is forward-only and never executes *.down.sql; this file
-- exists for manual rollback / parity with the earlier numbered migrations.)
--
-- NOTE: decks.Service.load SELECTs `language` by name, so rolling this back
-- REQUIRES rolling the backend back past the commit that added it — otherwise
-- every deck read fails with "column language does not exist" (SQLSTATE 42703).
-- Dropping the column also discards the authored language of every deck; the
-- decks fall back to being treated as written in their locale.
ALTER TABLE presentations DROP COLUMN IF EXISTS language;
