-- Mirrors the managed database bfdb the way it is before the bootstrap runs (ADR-091 item 5, ADR-094 item 11; snapshot
-- 2026-11-11, docs/runbooks/bfdb-postgres.md): the login doadmin is not a superuser; it can log in, create roles and
-- databases, replicate and bypass row security, and inherits the managed group roles. The roles migrator, app and
-- monitor are what `doctl databases user create` leaves: LOGIN and a password, nothing else; doadmin may act as each
-- of them and rename them. The image's bootstrap superuser (POSTGRES_USER) only runs this file.
-- What follows is done by the bootstrap, `pnpm local:up` (database/bootstrap, ADR-094): the roles bf, bf_migrator,
-- bf_backend, bf_debezium and bf_monitor, the owner bf, the schemas, the passwords.
-- The database names bf_dev and bf_test are fixed; bf_test marks a test database, and behavioural tests refuse any
-- other (TST-3). All passwords here are the local dummy bf_local_only (compose.yaml, top).
CREATE ROLE _doadmin_auditing NOLOGIN;
CREATE ROLE _doadmin_managed NOLOGIN IN ROLE _doadmin_auditing, pg_create_subscription, pg_read_all_stats,
  pg_signal_autovacuum_worker, pg_signal_backend, pg_stat_scan_tables;
CREATE ROLE doadmin_group NOLOGIN IN ROLE _doadmin_managed;
CREATE ROLE doadmin LOGIN CREATEROLE CREATEDB REPLICATION BYPASSRLS PASSWORD 'bf_local_only' IN ROLE doadmin_group;

CREATE ROLE migrator LOGIN PASSWORD 'bf_local_only';
CREATE ROLE app LOGIN PASSWORD 'bf_local_only';
CREATE ROLE monitor LOGIN PASSWORD 'bf_local_only';
GRANT migrator, app, monitor TO doadmin WITH ADMIN OPTION, INHERIT TRUE, SET TRUE;

ALTER DATABASE bf_dev OWNER TO doadmin;
CREATE DATABASE bf_test OWNER doadmin;
