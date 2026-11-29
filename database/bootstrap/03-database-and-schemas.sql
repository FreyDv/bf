-- Bootstrap, file 3 of 4 (ADR-091 item 3, ADR-094 items 8 and 10). The database, its owner, the connection rights and
-- the schemas, in the database the admin login is connected to. The existing state is brought to the target: the
-- state the old database/roles/01-03 left on bfdb (owner migrator, CREATE on the database, default privileges of
-- migrator, search_path of migrator) ends up the same as a database that never had it.

-- The owner of the schema app and of the database is bf. Only an owner may be changed by the login itself (without
-- SET ROLE), so this comes first. The schema goes before the database: ALTER SCHEMA ... OWNER needs CREATE on the
-- database for the login, which it has while the database is still owned by it or by a role it inherits, and not after
-- bf owns it. The new owner needs SET for the login (file 2) and, for the database, the login needs CREATEDB (file 1).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'app' AND nspowner <> 'bf'::regrole) THEN
    ALTER SCHEMA app OWNER TO bf;
    RAISE NOTICE 'schema app is now owned by bf';
  END IF;
  IF (SELECT datdba FROM pg_database WHERE datname = current_database()) <> 'bf'::regrole THEN
    EXECUTE format('ALTER DATABASE %I OWNER TO bf', current_database());
    RAISE NOTICE 'database % is now owned by bf', current_database();
  END IF;
END
$$;

-- What the old files left behind on migrator, removed while the old name is still the one its entries carry: the
-- default privileges for app and the search_path of the role in this database. The login acts for bf_migrator
-- through the membership it holds on the renamed role.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_default_acl
    WHERE defaclrole = 'bf_migrator'::regrole
      AND defaclnamespace = (SELECT oid FROM pg_namespace WHERE nspname = 'app')
  ) THEN
    ALTER DEFAULT PRIVILEGES FOR ROLE bf_migrator IN SCHEMA app REVOKE ALL ON TABLES FROM bf_backend;
    ALTER DEFAULT PRIVILEGES FOR ROLE bf_migrator IN SCHEMA app REVOKE ALL ON SEQUENCES FROM bf_backend;
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_db_role_setting s
    WHERE s.setrole = 'bf_migrator'::regrole AND s.setdatabase = (SELECT oid FROM pg_database WHERE datname = current_database())
  ) THEN
    EXECUTE format('ALTER ROLE bf_migrator IN DATABASE %I RESET search_path', current_database());
  END IF;
END
$$;

-- From here on the login acts as bf (SET ROLE, which file 2 granted): bf owns the database, so these are the grants
-- of the owner and a second run finds them as they are.
SET LOCAL ROLE bf;

-- Only the roles of the model and the admin login connect; nobody gets the CONNECT and TEMPORARY of PUBLIC. The admin
-- login's own CONNECT is granted after the owner change, which moved the old owner's entries to bf (ADR-094 item 9).
-- bf_migrator holds no CREATE on the database: it does DDL as bf (ADR-091 item 1, ADR-094 item 8).
DO $$
DECLARE
  admin_login text := session_user;
BEGIN
  EXECUTE format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database());
  EXECUTE format('REVOKE CREATE ON DATABASE %I FROM bf_migrator', current_database());
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO bf_migrator, bf_backend, bf_debezium, bf_monitor, %I',
    current_database(), admin_login);
END
$$;

-- No role creates objects in public; the application lives in the schema app.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

-- app: the application's tables. bf_backend and bf_debezium use the schema and never create in it; what bf creates in
-- it is readable and writable by bf_backend at once, with no grant per table (ADR-091 item 3). Debezium's rights on
-- single tables are granted by the migrations that create them (ADR-089 item 9).
CREATE SCHEMA IF NOT EXISTS app;
REVOKE ALL ON SCHEMA app FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO bf_backend, bf_debezium;
ALTER DEFAULT PRIVILEGES IN SCHEMA app GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO bf_backend;
ALTER DEFAULT PRIVILEGES IN SCHEMA app GRANT USAGE, SELECT ON SEQUENCES TO bf_backend;

-- migrations: the history of the runner (ADR-092 item 4), owned by bf, granted to nobody.
CREATE SCHEMA IF NOT EXISTS migrations;
REVOKE ALL ON SCHEMA migrations FROM PUBLIC;
