CREATE TABLE "app"."spot" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"status" text NOT NULL,
	"printed_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" bigint NOT NULL,
	CONSTRAINT "spot_status_check" CHECK ("app"."spot"."status" in ('draft', 'printed', 'installed', 'pending_activation', 'active', 'inactive', 'removed', 'archived')),
	CONSTRAINT "spot_printed_at_check" CHECK (("app"."spot"."status" <> 'draft' or "app"."spot"."printed_at" is null) and ("app"."spot"."status" in ('draft', 'archived') or "app"."spot"."printed_at" is not null)),
	CONSTRAINT "spot_version_check" CHECK ("app"."spot"."version" > 0)
);
--> statement-breakpoint
CREATE TABLE "app"."spot_audit" (
	"spot_id" uuid NOT NULL,
	"version" bigint NOT NULL,
	"actor_id" uuid NOT NULL,
	"operation" text NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"reason" text,
	CONSTRAINT "spot_audit_pkey" PRIMARY KEY("spot_id","version"),
	CONSTRAINT "spot_audit_reason_length_check" CHECK (char_length("app"."spot_audit"."reason") <= 1000)
);
--> statement-breakpoint
CREATE TABLE "app"."spot_creation" (
	"actor_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"spot_id" uuid NOT NULL,
	CONSTRAINT "spot_creation_pkey" PRIMARY KEY("actor_id","request_id"),
	CONSTRAINT "spot_creation_spot_id_unique" UNIQUE("spot_id")
);
--> statement-breakpoint
CREATE TABLE "app"."spot_installation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"spot_id" uuid NOT NULL,
	"latitude" double precision NOT NULL,
	"longitude" double precision NOT NULL,
	"address" text,
	"installed_at" timestamp with time zone NOT NULL,
	"removed_at" timestamp with time zone,
	"name" text,
	"description" text,
	"finding_instructions" text,
	CONSTRAINT "spot_installation_latitude_check" CHECK ("app"."spot_installation"."latitude" between -90 and 90),
	CONSTRAINT "spot_installation_longitude_check" CHECK ("app"."spot_installation"."longitude" between -180 and 180),
	CONSTRAINT "spot_installation_removed_at_check" CHECK ("app"."spot_installation"."removed_at" is null or "app"."spot_installation"."removed_at" >= "app"."spot_installation"."installed_at"),
	CONSTRAINT "spot_installation_address_length_check" CHECK (char_length("app"."spot_installation"."address") <= 300),
	CONSTRAINT "spot_installation_name_length_check" CHECK (char_length("app"."spot_installation"."name") <= 120),
	CONSTRAINT "spot_installation_description_length_check" CHECK (char_length("app"."spot_installation"."description") <= 4000),
	CONSTRAINT "spot_installation_finding_instructions_length_check" CHECK (char_length("app"."spot_installation"."finding_instructions") <= 2000)
);
--> statement-breakpoint
CREATE TABLE "app"."spot_media" (
	"installation_id" uuid NOT NULL,
	"media_id" uuid NOT NULL,
	"sort_order" integer NOT NULL,
	CONSTRAINT "spot_media_pkey" PRIMARY KEY("installation_id","media_id"),
	CONSTRAINT "spot_media_sort_order_uq" UNIQUE("installation_id","sort_order"),
	CONSTRAINT "spot_media_sort_order_check" CHECK ("app"."spot_media"."sort_order" between 0 and 9)
);
--> statement-breakpoint
ALTER TABLE "app"."spot_audit" ADD CONSTRAINT "spot_audit_spot_id_spot_id_fk" FOREIGN KEY ("spot_id") REFERENCES "app"."spot"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."spot_creation" ADD CONSTRAINT "spot_creation_spot_id_spot_id_fk" FOREIGN KEY ("spot_id") REFERENCES "app"."spot"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."spot_installation" ADD CONSTRAINT "spot_installation_spot_id_spot_id_fk" FOREIGN KEY ("spot_id") REFERENCES "app"."spot"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."spot_media" ADD CONSTRAINT "spot_media_installation_id_spot_installation_id_fk" FOREIGN KEY ("installation_id") REFERENCES "app"."spot_installation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "spot_owner_id_idx" ON "app"."spot" USING btree ("owner_id");--> statement-breakpoint
CREATE UNIQUE INDEX "spot_installation_open_uq" ON "app"."spot_installation" USING btree ("spot_id") WHERE "app"."spot_installation"."removed_at" is null;--> statement-breakpoint
CREATE INDEX "spot_installation_spot_id_installed_at_idx" ON "app"."spot_installation" USING btree ("spot_id","installed_at");