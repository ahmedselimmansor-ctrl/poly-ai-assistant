-- Revert 053: drop the denormalised slide count.
-- (The embedded runner is forward-only and never executes *.down.sql; this file
-- exists for manual rollback / parity with the earlier numbered migrations.)
--
-- Safe to run against a NEWER backend as well as an older one: handleList reads
-- COALESCE(slide_count, jsonb_array_length(slides)), so dropping the column only
-- costs the query its fast path — it does not error. That is the opposite of
-- 052, where rolling back REQUIRES rolling the backend back too.
ALTER TABLE presentations DROP COLUMN IF EXISTS slide_count;
