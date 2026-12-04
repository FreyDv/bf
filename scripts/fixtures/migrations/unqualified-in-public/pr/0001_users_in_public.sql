-- 0000_users.sql names no schema; the runner's search_path is public, so it landed there (ADR-092 item 4).
CREATE VIEW user_emails AS SELECT email FROM public.users;
