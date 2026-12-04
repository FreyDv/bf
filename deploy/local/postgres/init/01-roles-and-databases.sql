-- Mirrors the managed database bfdb (ADR-018, ADR-029; snapshot docs/runbooks/bfdb-postgres.md): the one login doadmin
-- is not a superuser; it can log in, create roles and databases, replicate and bypass row security, and inherits the
-- managed group roles. It owns both databases and is used by the app, the migrations, the tests and Debezium. The
-- image's bootstrap superuser (POSTGRES_USER) only runs this file.
-- The database names bf_dev and bf_test are fixed; bf_test marks a test database, and behavioural tests refuse any
-- other (TST-3). The password is the local dummy bf_local_only (compose.yaml, top). The schema app exists in both, as
-- in bf on bfdb, so the first migration does not create it (ADR-019 items 10, 11).
CREATE ROLE _doadmin_auditing NOLOGIN;
CREATE ROLE _doadmin_managed NOLOGIN IN ROLE _doadmin_auditing, pg_create_subscription, pg_read_all_stats,
  pg_signal_autovacuum_worker, pg_signal_backend, pg_stat_scan_tables;
CREATE ROLE doadmin_group NOLOGIN IN ROLE _doadmin_managed;
CREATE ROLE doadmin LOGIN CREATEROLE CREATEDB REPLICATION BYPASSRLS PASSWORD 'bf_local_only' IN ROLE doadmin_group;

ALTER DATABASE bf_dev OWNER TO doadmin;
CREATE DATABASE bf_test OWNER doadmin;

\connect bf_dev
CREATE SCHEMA app AUTHORIZATION doadmin;
\connect bf_test
CREATE SCHEMA app AUTHORIZATION doadmin;
