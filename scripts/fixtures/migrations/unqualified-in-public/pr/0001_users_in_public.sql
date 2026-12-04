-- 0000_users.sql names no schema; the runner's search_path is public, so it landed there (ADR-019 items 14-17, 20, 21).
CREATE VIEW user_emails AS SELECT email FROM public.users;
