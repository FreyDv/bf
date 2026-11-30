-- Bootstrap, file 4 of 4 (ADR-094 item 10). The read-only role of postgres_exporter (ADR-086): it connects to the
-- database and reads statistics, never data. Its password is not touched here (ADR-091 item 4): DigitalOcean sets it.
-- bf_monitor holds nothing on the schema app or its tables; its CONNECT on the database is granted in file 3.
-- pg_monitor is the built-in role for exactly this. On DigitalOcean the admin login is not a superuser and cannot
-- grant it (`permission denied to grant role`, docs/runbooks/bfdb-postgres.md), so each role it is made of is tried on
-- its own and the ones that are refused are skipped. A role that is already granted stays: the grant is repeatable.
DO $$
DECLARE
  part text;
BEGIN
  BEGIN
    GRANT pg_monitor TO bf_monitor;
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'pg_monitor refused (%); granting its parts one by one', SQLERRM;
    FOREACH part IN ARRAY ARRAY['pg_read_all_stats', 'pg_read_all_settings', 'pg_stat_scan_tables'] LOOP
      BEGIN
        EXECUTE format('GRANT %I TO bf_monitor', part);
      EXCEPTION WHEN insufficient_privilege THEN
        RAISE NOTICE '% refused (%)', part, SQLERRM;
      END;
    END LOOP;
  END;
END
$$;
