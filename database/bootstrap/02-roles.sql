-- Bootstrap, file 2 of 4 (ADR-091 items 1 and 2). The roles of the database, their attributes and memberships. Roles
-- are cluster-wide, so a run for another database of the same cluster finds them ready. Passwords are not here: the last
-- step of the bootstrap sets them from code, and no file holds one (ADR-094 item 6).

-- ADR-091 item 2: the roles DigitalOcean created (`doctl databases user create`) get their new names, only when the
-- old one exists and the new one does not. A rename keeps the SCRAM password and the ownership of objects.
DO $$
DECLARE
  old_role text;
  new_role text;
BEGIN
  FOR old_role, new_role IN VALUES ('migrator', 'bf_migrator'), ('app', 'bf_backend'), ('monitor', 'bf_monitor') LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = old_role)
       AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = new_role) THEN
      EXECUTE format('ALTER ROLE %I RENAME TO %I', old_role, new_role);
      RAISE NOTICE 'role % renamed to %', old_role, new_role;
    END IF;
  END LOOP;
END
$$;

-- ADR-091 item 1: the attributes. A role is created when it is missing and changed only when it differs: a no-op
-- ALTER ROLE still demands the privilege to change the role. SUPERUSER and BYPASSRLS are never named here (only a
-- superuser may name them); the check at the end refuses a role that has either.
DO $$
DECLARE
  spec record;
BEGIN
  FOR spec IN
    SELECT * FROM (VALUES
      ('bf',          false, false),
      ('bf_migrator', true,  true),
      ('bf_backend',  true,  false),
      ('bf_debezium', true,  true),
      ('bf_monitor',  true,  false)
    ) AS roles(name, can_login, replication)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = spec.name) THEN
      EXECUTE format('CREATE ROLE %I %s %s NOCREATEROLE NOCREATEDB',
        spec.name,
        CASE WHEN spec.can_login THEN 'LOGIN' ELSE 'NOLOGIN' END,
        CASE WHEN spec.replication THEN 'REPLICATION' ELSE 'NOREPLICATION' END);
      RAISE NOTICE 'role % created', spec.name;
    ELSIF EXISTS (
      SELECT 1 FROM pg_roles r
      WHERE r.rolname = spec.name
        AND (r.rolcanlogin <> spec.can_login OR r.rolreplication <> spec.replication
             OR r.rolcreaterole OR r.rolcreatedb)
    ) THEN
      EXECUTE format('ALTER ROLE %I %s %s NOCREATEROLE NOCREATEDB',
        spec.name,
        CASE WHEN spec.can_login THEN 'LOGIN' ELSE 'NOLOGIN' END,
        CASE WHEN spec.replication THEN 'REPLICATION' ELSE 'NOREPLICATION' END);
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM pg_roles
    WHERE rolname IN ('bf', 'bf_migrator', 'bf_backend', 'bf_debezium', 'bf_monitor') AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'bootstrap: one of bf, bf_migrator, bf_backend, bf_debezium, bf_monitor has SUPERUSER or BYPASSRLS; remove it first (ADR-091 item 1)';
  END IF;
END
$$;

-- bf_migrator does DDL as bf and nothing else: SET without INHERIT (ADR-091 item 1). The admin login may act as bf
-- only by an explicit SET ROLE, never through inheritance (ADR-094 item 9).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_auth_members m
    WHERE m.roleid = 'bf'::regrole AND m.member = 'bf_migrator'::regrole
      AND m.set_option AND NOT m.inherit_option AND NOT m.admin_option
  ) THEN
    GRANT bf TO bf_migrator WITH SET TRUE, INHERIT FALSE, ADMIN FALSE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_auth_members m
    WHERE m.roleid = 'bf'::regrole AND m.member = current_user::regrole
      AND m.grantor = current_user::regrole AND m.set_option AND NOT m.inherit_option
  ) THEN
    GRANT bf TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;
  END IF;
END
$$;
