-- Down: drop google_sub and restore NOT NULL on password_hash.
-- NOTE: fails on rollback if any Google-only accounts (password_hash IS
-- NULL) exist by then — intentional, forces a manual decision rather than
-- silently corrupting those rows with an empty-string password_hash.
ALTER TABLE users DROP COLUMN IF EXISTS google_sub;
ALTER TABLE users ALTER COLUMN password_hash SET NOT NULL;
