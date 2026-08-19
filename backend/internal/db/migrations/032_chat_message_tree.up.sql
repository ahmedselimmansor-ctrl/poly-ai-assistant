-- 032: conversation branching foundation. chat_messages become a TREE via
-- parent_id, and each chat tracks its active leaf, so editing / regenerating a
-- turn can keep the previous version as a sibling branch (Claude-style < N/M >)
-- instead of discarding it. Idempotent + re-runnable.
--
-- Backfill turns every EXISTING linear chat into a valid single-branch tree
-- (each message's parent = the one before it; the chat's active leaf = its last
-- message), so nothing changes for old conversations and the append path that
-- defaults parent_id to the active leaf keeps producing identical linear chains.

ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS parent_id UUID REFERENCES chat_messages(id) ON DELETE CASCADE;
ALTER TABLE chats ADD COLUMN IF NOT EXISTS active_leaf_id UUID;
CREATE INDEX IF NOT EXISTS chat_messages_parent_idx ON chat_messages(parent_id);

-- parent_id = the immediately-preceding message in the same chat (only where
-- unset, so a re-run is a no-op).
WITH ordered AS (
  SELECT id, LAG(id) OVER (PARTITION BY chat_id ORDER BY created_at, id) AS prev_id
  FROM chat_messages
)
UPDATE chat_messages m
SET parent_id = o.prev_id
FROM ordered o
WHERE m.id = o.id AND o.prev_id IS NOT NULL AND m.parent_id IS NULL;

-- active leaf = the chat's most-recent message.
UPDATE chats c
SET active_leaf_id = (
  SELECT m.id FROM chat_messages m
  WHERE m.chat_id = c.id
  ORDER BY m.created_at DESC, m.id DESC
  LIMIT 1
)
WHERE c.active_leaf_id IS NULL
  AND EXISTS (SELECT 1 FROM chat_messages m WHERE m.chat_id = c.id);
