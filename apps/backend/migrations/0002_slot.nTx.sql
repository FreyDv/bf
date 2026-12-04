-- The logical replication slot of Debezium, <database>_slot (ADR-021 item 2): bf_slot on bfdb, bf_dev_slot and
-- bf_test_slot locally. Created only when missing; an existing slot keeps its position (ADR-019 items 3, 18). Postgres
-- refuses to create a logical slot inside a transaction that has written, hence a file of its own without one.
SELECT pg_create_logical_replication_slot(current_database() || '_slot', 'pgoutput')
WHERE NOT EXISTS (SELECT 1 FROM pg_replication_slots WHERE slot_name = current_database() || '_slot');
