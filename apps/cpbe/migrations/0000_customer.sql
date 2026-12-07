CREATE TABLE "app"."customer" (
	"id" uuid PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"status" text NOT NULL,
	"auth0_user_id" text,
	"email_verified" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"activated_at" timestamp with time zone,
	"updated_at" timestamp with time zone NOT NULL,
	"version" bigint NOT NULL,
	CONSTRAINT "customer_email_unique" UNIQUE("email"),
	CONSTRAINT "customer_auth0_user_id_unique" UNIQUE("auth0_user_id"),
	CONSTRAINT "customer_email_length_check" CHECK (char_length("app"."customer"."email") <= 254),
	CONSTRAINT "customer_status_check" CHECK ("app"."customer"."status" in ('pending', 'active')),
	CONSTRAINT "customer_auth0_user_id_check" CHECK (("app"."customer"."status" = 'pending') = ("app"."customer"."auth0_user_id" is null)),
	CONSTRAINT "customer_activated_at_check" CHECK (("app"."customer"."status" = 'pending') = ("app"."customer"."activated_at" is null))
);
--> statement-breakpoint
CREATE TABLE "app"."customer_access_event" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"customer_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"auth0_user_id" text NOT NULL,
	"email" text NOT NULL,
	"connection" text NOT NULL,
	"ip" "inet",
	"user_agent" text,
	"occurred_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_access_event_kind_check" CHECK ("app"."customer_access_event"."kind" in ('registration', 'login')),
	CONSTRAINT "customer_access_event_user_agent_length_check" CHECK (char_length("app"."customer_access_event"."user_agent") <= 512)
);
--> statement-breakpoint
CREATE TABLE "app"."email_blocklist" (
	"value" text NOT NULL,
	"kind" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_blocklist_pkey" PRIMARY KEY("value"),
	CONSTRAINT "email_blocklist_kind_check" CHECK ("app"."email_blocklist"."kind" in ('address', 'domain')),
	CONSTRAINT "email_blocklist_value_lower_check" CHECK ("app"."email_blocklist"."value" = lower("app"."email_blocklist"."value"))
);
--> statement-breakpoint
ALTER TABLE "app"."customer_access_event" ADD CONSTRAINT "customer_access_event_customer_id_customer_id_fk" FOREIGN KEY ("customer_id") REFERENCES "app"."customer"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "customer_pending_created_at_idx" ON "app"."customer" USING btree ("created_at") WHERE "app"."customer"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "customer_access_event_customer_id_idx" ON "app"."customer_access_event" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "customer_access_event_occurred_at_idx" ON "app"."customer_access_event" USING btree ("occurred_at");