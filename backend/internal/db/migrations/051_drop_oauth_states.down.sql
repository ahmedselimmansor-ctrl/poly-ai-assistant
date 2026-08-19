-- Reverse of 051: recreate the oauth_states table exactly as 018 defined it, so
-- the drop is fully reversible (the table would be empty — it only ever held
-- short-lived, opportunistically-swept rows).
CREATE TABLE IF NOT EXISTS oauth_states (
    state         TEXT PRIMARY KEY,
    user_id       UUID NOT NULL,
    mcp_id        TEXT NOT NULL,
    code_verifier TEXT NOT NULL DEFAULT '',
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS oauth_states_created_idx ON oauth_states (created_at);
