-- pair: apps/backend/src/db/schema/cdc-heartbeat.persistence-model.ts
CREATE TABLE "cdc_heartbeat" (
	"id" smallint PRIMARY KEY NOT NULL,
	"ts" timestamp with time zone NOT NULL,
	CONSTRAINT "cdc_heartbeat_id_check" CHECK ("cdc_heartbeat"."id" = 1)
);
