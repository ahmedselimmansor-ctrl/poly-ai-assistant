-- 059: Artifacts — durable storage for Canvas deliverables.
--
-- An "artifact" is a self-contained, model-generated deliverable the Canvas
-- already knows how to render: kind = 'html' | 'svg' (live in a sandboxed
-- iframe), 'document' (Markdown), or 'code' (read-only highlighted file).
-- Until now a Canvas deliverable lived only in the chat turn that produced it
-- and died with the tab. These two tables give it an identity, a revision
-- history, and an optional public link.
--
-- Two tables, not one, because an artifact is EDITED: "make the chart blue"
-- appends a revision rather than overwriting. artifacts is the stable identity
-- (title/kind/ownership/share state) and artifact_versions is the append-only
-- body log. head_version denormalises "which version is current" onto the
-- parent so the list endpoint never has to aggregate the version table.
--
-- chat_id is the ORIGIN chat and is deliberately NULLable with ON DELETE SET
-- NULL: an artifact outlives the conversation it was born in. Deleting the chat
-- must not delete the deliverable, it just loses the backlink. Contrast
-- user_id, which is ON DELETE CASCADE — an artifact has no meaning without an
-- owner.
CREATE TABLE IF NOT EXISTS artifacts (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    chat_id      UUID REFERENCES chats(id) ON DELETE SET NULL,  -- origin chat; survives its deletion
    title        TEXT NOT NULL,
    kind         TEXT NOT NULL,                  -- 'html' | 'svg' | 'document' | 'code'
    language     TEXT NOT NULL DEFAULT '',       -- highlight language for kind='code' (e.g. 'python')
    head_version INTEGER NOT NULL DEFAULT 1,     -- artifact_versions.version currently considered current
    -- share_id is the capability URL for GET /api/artifacts/shared/{shareId}.
    -- NULL until shared; minted by the Postgres gen_random_uuid() default on
    -- the share endpoint (same discipline as shares.id in 001) rather than a
    -- hand-rolled token, and set back to NULL on revoke so the old link 404s.
    -- UNIQUE both enforces that and gives the public lookup its index.
    share_id     UUID UNIQUE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Covers the list endpoint verbatim: WHERE user_id = $1 ORDER BY updated_at DESC.
-- The id DESC tiebreak keeps the sort TOTAL for two artifacts saved in the same
-- millisecond (the lesson of migration 054).
CREATE INDEX IF NOT EXISTS artifacts_user_idx ON artifacts (user_id, updated_at DESC, id DESC);

-- Reuse the shared touch_updated_at() from 001_init.up.sql:66 — do NOT redeclare
-- it. Every UPDATE (rename, head bump, share, revoke) restamps updated_at, which
-- is exactly what the "recently worked on" list ordering wants.
DROP TRIGGER IF EXISTS artifacts_touch ON artifacts;
CREATE TRIGGER artifacts_touch BEFORE UPDATE ON artifacts FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Append-only revision log. No updated_at (and so no touch trigger): a version's
-- body is immutable once written — an edit is a NEW row, which is the whole point
-- of the timeline the Canvas renders.
CREATE TABLE IF NOT EXISTS artifact_versions (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    artifact_id UUID NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
    version     INTEGER NOT NULL,          -- 1-based, dense, per artifact
    code        TEXT NOT NULL,             -- the deliverable body (HTML/SVG/Markdown/source)
    prompt      TEXT NOT NULL DEFAULT '',  -- what the user asked for, shown on the timeline
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Load-bearing, not decorative: the version number is derived server-side by
    -- an INSERT ... SELECT COALESCE(MAX(version),0)+1 under a FOR UPDATE lock on
    -- the parent row. This constraint is the backstop that turns any residual
    -- race into a clean 23505 (retried once, then 409) instead of two rows
    -- silently claiming version N.
    UNIQUE (artifact_id, version)
);

-- version DESC because every read is either "the newest" (MAX(version) on the
-- append path) or the timeline rendered newest-first.
--
-- HONEST NOTE for whoever tunes this next: this index is REDUNDANT with the
-- UNIQUE(artifact_id, version) constraint's implicit btree. Postgres scans a
-- btree backwards at the same cost, so the ASC index already serves both
-- ORDER BY version DESC and MAX(version). It is created because the agreed
-- schema contract specifies it and the write volume here is one row per artifact
-- edit, so the extra index maintenance is negligible — but if this table ever
-- gets hot, this is the first thing to drop.
CREATE INDEX IF NOT EXISTS artifact_versions_artifact_idx ON artifact_versions (artifact_id, version DESC);
