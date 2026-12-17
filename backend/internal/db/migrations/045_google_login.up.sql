-- 045: Google Sign-In support.
--
-- Adds google_sub (Google's stable, opaque per-account subject identifier
-- from the verified ID token) as the lookup key for "Sign in with Google",
-- and relaxes password_hash to nullable so a Google-only account doesn't
-- need a placeholder password. The real invariant (a NULL password_hash
-- means "no password set, reject any password-login attempt") is enforced
-- in Go (auth.Service.CheckPassword) rather than a DB CHECK constraint, to
-- keep the failure path on the same timing-safe dummy-hash comparison as a
-- wrong password.
--
-- google_sub, not email, is the primary link: if a user's Google email ever
-- changes, their Poly AI Assistant account (and every owned chat/space/asset row via
-- the existing user_id FKs) stays put.

ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub TEXT UNIQUE;
