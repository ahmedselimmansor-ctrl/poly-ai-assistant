-- 048 (ADM-9, partial): make audit_log tamper-evident / append-only.
--
-- audit_log is the accountability trail for sensitive admin + auth mutations.
-- Today the app DB role can freely UPDATE or DELETE those rows, so the log a
-- compromised or malicious operator would need to falsify is fully rewritable.
--
-- There is NO retention/delete job for audit_log today (grep across the Go
-- backend finds zero `DELETE FROM audit_log` and zero UPDATE of it), so
-- blocking UPDATE/DELETE only hardens append-only accountability and cannot
-- break any existing legit code path. A future retention reaper (ADM-16) would
-- run as a SECURITY DEFINER function that is explicitly granted an exception;
-- until then nothing legitimately mutates this table.
--
-- Two layers, both additive and reversible:
--   1. REVOKE UPDATE, DELETE from the connected app role. The concrete role
--      name isn't statically known (it comes from the runtime DATABASE_URL), so
--      we revoke from current_user — the very role the migration (and therefore
--      the app) connects as. INSERT/SELECT are untouched, so writing and
--      reading the log is unaffected.
--   2. A BEFORE UPDATE OR DELETE trigger that RAISEs, as defense-in-depth in
--      case the app ever connects as a superuser/owner (for whom REVOKE is a
--      no-op). The trigger blocks the same operations the REVOKE targets.
--
-- Idempotent: CREATE OR REPLACE FUNCTION + DROP TRIGGER IF EXISTS before
-- CREATE TRIGGER; REVOKE is naturally idempotent.

-- 1. Strip UPDATE/DELETE from the role the app connects as.
DO $$
BEGIN
    EXECUTE format('REVOKE UPDATE, DELETE ON audit_log FROM %I', current_user);
END $$;

-- 2. Defense-in-depth trigger: reject any UPDATE/DELETE outright.
CREATE OR REPLACE FUNCTION audit_log_append_only()
RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'audit_log is append-only: % is not permitted', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS audit_log_no_mutate ON audit_log;
CREATE TRIGGER audit_log_no_mutate
    BEFORE UPDATE OR DELETE ON audit_log
    FOR EACH ROW EXECUTE FUNCTION audit_log_append_only();
