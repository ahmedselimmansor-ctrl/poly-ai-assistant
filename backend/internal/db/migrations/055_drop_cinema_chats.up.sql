-- Cinema Studio was removed from the product (web, desktop, Android). Its
-- conversation/film history (migration 037) is real user data, not scaffolding
-- -- explicit product decision to delete it rather than leave an orphaned
-- table no code will ever read again.
DROP TABLE IF EXISTS cinema_chats;
