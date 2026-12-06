CREATE TABLE "cdc_heartbeat" (
	"id" smallint PRIMARY KEY NOT NULL,
	"ts" timestamp with time zone NOT NULL,
	CONSTRAINT "cdc_heartbeat_id_check" CHECK ("cdc_heartbeat"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "app"."deo" (
	"seq" bigserial PRIMARY KEY NOT NULL,
	"event_id" uuid NOT NULL,
	"aggregate_type" text NOT NULL,
	"aggregate_id" uuid NOT NULL,
	"subject" text NOT NULL,
	"version" bigint NOT NULL,
	"schema_version" integer NOT NULL,
	"payload" jsonb NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"correlation_id" uuid NOT NULL,
	"causation_id" uuid,
	"user_id" uuid,
	CONSTRAINT "deo_event_id_unique" UNIQUE("event_id"),
	CONSTRAINT "deo_subject_check" CHECK ("app"."deo"."subject" ~ '^[A-Z][A-Z0-9_]*\.(CREATED|UPDATED|DELETED)\.[A-Z][A-Z0-9_]*$')
);
