-- 039: Skills feature removed from the product. Drop its now-dead columns from
-- the existing tables. The frontend picker, the /api/skills catalog endpoints,
-- and the chat system-prompt skill injection are all gone (mirrors the
-- connectors removal in 038). Idempotent; safe to re-run.
ALTER TABLE spaces   DROP COLUMN IF EXISTS skills CASCADE;
ALTER TABLE features DROP COLUMN IF EXISTS skills CASCADE;
ALTER TABLE features DROP COLUMN IF EXISTS skills_customized CASCADE;
