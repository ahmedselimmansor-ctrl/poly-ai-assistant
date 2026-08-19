-- Drop the dead oauth_states table. It backed the removed MCP-connector OAuth
-- authorization-code flow (created in 018_oauth_states); ZERO Go code references
-- it anymore (grep-verified across backend/internal). Reversible: the .down
-- migration recreates the exact original schema.
DROP TABLE IF EXISTS oauth_states;
