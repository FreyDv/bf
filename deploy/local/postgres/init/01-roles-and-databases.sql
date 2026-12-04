-- Mirrors the managed database bfdb (ADR-018, ADR-029; snapshot docs/runbooks/bfdb-postgres.md): the one login doadmin
-- is not a superuser; it can log in, create roles and databases, replicate and bypass row security, and inherits the
-- managed group roles. It owns every database and is used by the apps, the migrations, the tests and Debezium. The
-- image's bootstrap superuser (POSTGRES_USER) only runs this file.
-- The database names are fixed: mal_dev and mal_test for malfbe (mal on bfdb), cp_dev and cp_test for cpbe (cp on
-- bfdb); a _test name marks a test database, and behavioural tests refuse any other (TST-3). The password is the local
-- dummy bf_local_only (compose.yaml, top). The schema app is created here too, although the migration runner creates
-- it on bfdb (ADR-019 item 4): the shared-schema mode of @bf/test-db expects it before any migration has run
-- (ADR-015 item 18; the migrations run before the e2e tests with SCHEMA-2).
CREATE ROLE _doadmin_auditing NOLOGIN;
CREATE ROLE _doadmin_managed NOLOGIN IN ROLE _doadmin_auditing, pg_create_subscription, pg_read_all_stats,
  pg_signal_autovacuum_worker, pg_signal_backend, pg_stat_scan_tables;
CREATE ROLE doadmin_group NOLOGIN IN ROLE _doadmin_managed;
CREATE ROLE doadmin LOGIN CREATEROLE CREATEDB REPLICATION BYPASSRLS PASSWORD 'bf_local_only' IN ROLE doadmin_group;

ALTER DATABASE mal_dev OWNER TO doadmin;
CREATE DATABASE mal_test OWNER doadmin;
CREATE DATABASE cp_dev OWNER doadmin;
CREATE DATABASE cp_test OWNER doadmin;

\connect mal_dev
CREATE SCHEMA app AUTHORIZATION doadmin;
\connect mal_test
CREATE SCHEMA app AUTHORIZATION doadmin;
\connect cp_dev
CREATE SCHEMA app AUTHORIZATION doadmin;
\connect cp_test
CREATE SCHEMA app AUTHORIZATION doadmin;
