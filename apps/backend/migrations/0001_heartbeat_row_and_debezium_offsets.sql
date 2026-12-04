-- The one heartbeat row Debezium updates every minute (ADR-089 item 8, ADR-093 item 3).
INSERT INTO public.cdc_heartbeat (id, ts) VALUES (1, now());
--> statement-breakpoint
-- Debezium's offsets (ADR-089 item 10, ADR-093 item 4): the DDL is Debezium's own default for JdbcOffsetBackingStore,
-- so Debezium finds the table and creates nothing. The schema stays outside the publication.
CREATE SCHEMA debezium;
--> statement-breakpoint
CREATE TABLE debezium.debezium_offsets (
	id VARCHAR(36) NOT NULL,
	offset_key VARCHAR(1255),
	offset_val VARCHAR(1255),
	record_insert_ts TIMESTAMP NOT NULL,
	record_insert_seq INTEGER NOT NULL
);
