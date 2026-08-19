-- Best-effort reversal of 058, not a true inverse -- contrast with 057's
-- down migration, which is a lossless rollback because every 057 statement
-- was a RENAME. Here the up-migration was a data UPDATE, which forgets what
-- a row used to be, so this can only rebuild old values by current name, not
-- by tracing each row's actual history. Two gaps follow from that:
--
--   - It cannot distinguish an original 'go' user (correctly reverted here)
--     from a user who signs up fresh as 'pro' AFTER the up-migration ran --
--     both look identical by the time this runs, and both get sent to 'go'.
--   - It cannot restore the old-pro-tier ($70) users the up-migration moved
--     to 'max': they are now indistinguishable from users who were already
--     genuinely on 'max', so there is no WHERE clause that could pull them
--     back out to 'pro' without also grabbing real max subscribers.
--
-- Both gaps are accepted, not fixed, by running this.

UPDATE users SET plan = 'go' WHERE plan = 'pro';
