-- Run by the migration runner after every run, in one transaction (ADR-088 item 5, ADR-092 item 4). The publication
-- <database>_slot (ADR-093 item 1) holds every table of the schema app and public.cdc_heartbeat (ADR-089 item 2);
-- every table of app except deo has REPLICA IDENTITY FULL (ADR-089 item 3). Each is changed only where it differs, so
-- a run with nothing new changes nothing.
DO $$
DECLARE
  publication text := current_database() || '_slot';
  wanted text[];
  published text[];
  rel record;
BEGIN
  SELECT array_agg(format('%I.%I', schemaname, tablename) ORDER BY schemaname, tablename)
    INTO wanted
    FROM pg_tables
    WHERE schemaname = 'app' OR (schemaname = 'public' AND tablename = 'cdc_heartbeat');
  -- A publication cannot be created for no table; with none yet there is nothing to publish or to mark.
  IF wanted IS NULL THEN
    RETURN;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = publication) THEN
    EXECUTE format('CREATE PUBLICATION %I FOR TABLE %s', publication, array_to_string(wanted, ', '));
  ELSE
    SELECT array_agg(format('%I.%I', schemaname, tablename) ORDER BY schemaname, tablename)
      INTO published
      FROM pg_publication_tables
      WHERE pubname = publication;
    IF published IS DISTINCT FROM wanted THEN
      EXECUTE format('ALTER PUBLICATION %I SET TABLE %s', publication, array_to_string(wanted, ', '));
    END IF;
  END IF;

  FOR rel IN
    SELECT c.oid::regclass AS name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'app' AND c.relkind IN ('r', 'p') AND c.relname <> 'deo' AND c.relreplident <> 'f'
  LOOP
    EXECUTE format('ALTER TABLE %s REPLICA IDENTITY FULL', rel.name);
  END LOOP;
END
$$;
