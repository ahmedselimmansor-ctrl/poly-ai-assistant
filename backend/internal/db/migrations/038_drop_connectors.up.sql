-- Connectors / MCP feature removed from the product. Drop its now-orphaned
-- tables. No inbound FKs reference these (only user_connectors has an FK
-- pointing OUT to users), so CASCADE only removes their own indexes/constraints.
DROP TABLE IF EXISTS user_connectors CASCADE;
DROP TABLE IF EXISTS remote_connectors CASCADE;
DROP TABLE IF EXISTS oauth_states CASCADE;
