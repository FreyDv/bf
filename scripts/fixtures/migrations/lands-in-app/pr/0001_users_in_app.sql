-- 0000_users.sql names no schema; it must have landed in app (search_path app of the start options, ADR-061).
CREATE VIEW user_emails AS SELECT email FROM app.users;
