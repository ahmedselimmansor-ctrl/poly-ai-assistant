-- 058: rename the "go" plan tier to "pro" (same $20 price -- only the
-- underlying Polar product was relabeled in Polar's own dashboard, no new
-- product was created), and retire the old "plus" ($40) and old "pro" ($70)
-- tiers by folding their models into the bigger "max" tier ($167, was $100).
--
-- Order matters here and must not be swapped. 'pro' currently means the old
-- $70 tier; after this migration 'pro' means the new $20 tier (formerly
-- "go"). If the 'go' -> 'pro' rename ran first, the old-pro -> max UPDATE's
-- WHERE plan = 'pro' would then also catch the rows just renamed from 'go',
-- bumping every new-pro user to 'max' along with the real old-pro users. So
-- the old-pro -> max move MUST run first, while 'pro' still unambiguously
-- means the old $70 tier, and only then does 'go' get renamed to 'pro'.
--
-- The product owner confirms there are currently no active subscribers on
-- the old 'plus' or old 'pro' plan values, so in practice the first UPDATE
-- is a no-op. It's kept anyway as cheap insurance: if that assumption is
-- ever wrong, a real paying old-pro customer is moved UP into the tier that
-- now covers what they were paying for, rather than being silently
-- relabeled down into the new, cheaper $20 tier.
--
-- Old 'plus' rows are deliberately left untouched by this migration: there
-- is no plan value for them to collide with, and internal/billing/plans.go's
-- normPlan() already falls back any unrecognized plan string to 'free', so a
-- stray 'plus' row degrades safely on its own without needing a migration
-- step here.

UPDATE users SET plan = 'max' WHERE plan = 'pro';
UPDATE users SET plan = 'pro' WHERE plan = 'go';
