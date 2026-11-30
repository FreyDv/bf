-- Bootstrap, file 1 of 4 (ADR-091 item 3, ADR-094 item 9). Runs as the admin login (doadmin) on every deploy, one
-- transaction per file, repeatable. It refuses, with a message that names what is missing, when the login cannot do what
-- the files after it need; nothing is changed here.
-- The bootstrap never runs against a remote database from an agent session (AGENTS.md red flag 1): the Job of DEPLOY-2
-- and `pnpm local:up` run it.
DO $$
DECLARE
  missing text[] := ARRAY[]::text[];
  old_role text;
  new_role text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND rolcreaterole) THEN
    missing := array_append(missing, 'CREATEROLE');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND rolreplication) THEN
    missing := array_append(missing, 'REPLICATION');
  END IF;
  -- ALTER DATABASE ... OWNER needs CREATEDB (PostgreSQL docs, ALTER DATABASE).
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND rolcreatedb) THEN
    missing := array_append(missing, 'CREATEDB');
  END IF;
  IF cardinality(missing) > 0 THEN
    RAISE EXCEPTION 'bootstrap: the admin login % lacks %; give it these attributes (the owner does it in the DigitalOcean panel or as the superuser)',
      current_user, array_to_string(missing, ', ');
  END IF;

  -- The renames of ADR-091 item 2 need the ADMIN option on the old role. Only a rename that is going to happen counts.
  FOR old_role, new_role IN VALUES ('migrator', 'bf_migrator'), ('app', 'bf_backend'), ('monitor', 'bf_monitor') LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = old_role)
       AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = new_role)
       AND NOT EXISTS (
         SELECT 1 FROM pg_auth_members m
         WHERE m.roleid = (SELECT oid FROM pg_roles WHERE rolname = old_role)
           AND m.member = (SELECT oid FROM pg_roles WHERE rolname = current_user) AND m.admin_option
       ) THEN
      RAISE EXCEPTION 'bootstrap: the admin login % has no ADMIN option on the role %, so it cannot rename it to %; grant it (GRANT % TO % WITH ADMIN OPTION) as the superuser or rename the role by hand',
        current_user, old_role, new_role, old_role, current_user;
    END IF;
  END LOOP;
END
$$;
