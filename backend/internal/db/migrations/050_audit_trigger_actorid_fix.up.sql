-- 050 (ADM-9 follow-up): let the audit_log append-only guard tolerate the
-- FK-driven actor_id -> NULL update, without loosening anything else.
--
-- Migration 048 installed audit_log_append_only()/audit_log_no_mutate, a
-- BEFORE UPDATE OR DELETE trigger that RAISEs on EVERY update or delete to
-- keep the log append-only.
--
-- Problem: audit_log.actor_id (009_audit_log.up.sql:27) is declared
--   actor_id UUID REFERENCES users(id) ON DELETE SET NULL
-- In PostgreSQL, ON DELETE SET NULL executes an internal UPDATE on the
-- referencing rows, which fires ordinary BEFORE UPDATE row triggers. So
-- hard-deleting any user that ever acted in audit_log (every admin does)
-- trips audit_log_append_only(), aborts the DELETE, and breaks both admin
-- user deletion and the GDPR hard-delete/erasure path (047_fk_repair).
--
-- Fix: recreate the guard so it STILL blocks DELETE outright and STILL blocks
-- any normal UPDATE, but ALLOWS exactly the FK cascade's write: an UPDATE whose
-- ONLY change is actor_id going NOT NULL -> NULL, with every other column
-- byte-for-byte unchanged. This preserves append-only accountability (existing
-- data can only be anonymized, never edited or removed) while unblocking the
-- FK-driven anonymization.
--
-- Idempotent: CREATE OR REPLACE FUNCTION + DROP TRIGGER IF EXISTS before
-- CREATE TRIGGER. The REVOKE from 048 is left in place (unchanged).

CREATE OR REPLACE FUNCTION audit_log_append_only()
RETURNS trigger AS $$
BEGIN
    -- Allow ONLY the ON DELETE SET NULL cascade: actor_id NOT NULL -> NULL,
    -- every other column identical to OLD. IS NOT DISTINCT FROM is NULL-safe.
    IF TG_OP = 'UPDATE'
       AND OLD.actor_id IS NOT NULL
       AND NEW.actor_id IS NULL
       AND NEW.id         IS NOT DISTINCT FROM OLD.id
       AND NEW.target_id  IS NOT DISTINCT FROM OLD.target_id
       AND NEW.action     IS NOT DISTINCT FROM OLD.action
       AND NEW.details    IS NOT DISTINCT FROM OLD.details
       AND NEW.ip         IS NOT DISTINCT FROM OLD.ip
       AND NEW.user_agent IS NOT DISTINCT FROM OLD.user_agent
       AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
    THEN
        RETURN NEW;
    END IF;

    RAISE EXCEPTION 'audit_log is append-only: % is not permitted', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS audit_log_no_mutate ON audit_log;
CREATE TRIGGER audit_log_no_mutate
    BEFORE UPDATE OR DELETE ON audit_log
    FOR EACH ROW EXECUTE FUNCTION audit_log_append_only();
