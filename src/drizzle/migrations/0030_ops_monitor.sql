CREATE TYPE "public"."ops_event_level" AS ENUM('info', 'warn', 'error');--> statement-breakpoint
CREATE TYPE "public"."ops_service_status" AS ENUM('up', 'degraded', 'down');--> statement-breakpoint
CREATE TABLE "ops_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sourceId" uuid NOT NULL,
	"serviceKey" varchar(64),
	"level" "ops_event_level" NOT NULL,
	"kind" varchar(32) NOT NULL,
	"message" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"createdBy" varchar(100) NOT NULL,
	"ackedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "ops_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sourceId" uuid NOT NULL,
	"reportedAt" timestamp with time zone NOT NULL,
	"receivedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"metrics" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"templates" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ops_services" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sourceId" uuid NOT NULL,
	"key" varchar(64) NOT NULL,
	"name" varchar(120) NOT NULL,
	"kind" varchar(32) DEFAULT 'service' NOT NULL,
	"status" "ops_service_status" NOT NULL,
	"detail" text,
	"lastRunAt" timestamp with time zone,
	"lastRunOk" boolean,
	"intervalSeconds" integer,
	"statusChangedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"lastSeenAt" timestamp with time zone DEFAULT now() NOT NULL,
	"meta" jsonb
);
--> statement-breakpoint
CREATE TABLE "ops_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(64) NOT NULL,
	"name" varchar(120) NOT NULL,
	"staleAfterSeconds" integer DEFAULT 300 NOT NULL,
	"lastReportAt" timestamp with time zone,
	"ingestKeyId" uuid,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ops_events" ADD CONSTRAINT "ops_events_sourceId_ops_sources_id_fk" FOREIGN KEY ("sourceId") REFERENCES "public"."ops_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops_reports" ADD CONSTRAINT "ops_reports_sourceId_ops_sources_id_fk" FOREIGN KEY ("sourceId") REFERENCES "public"."ops_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops_services" ADD CONSTRAINT "ops_services_sourceId_ops_sources_id_fk" FOREIGN KEY ("sourceId") REFERENCES "public"."ops_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops_sources" ADD CONSTRAINT "ops_sources_ingestKeyId_api_keys_id_fk" FOREIGN KEY ("ingestKeyId") REFERENCES "public"."api_keys"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ops_events_source_at_idx" ON "ops_events" USING btree ("sourceId","at");--> statement-breakpoint
CREATE INDEX "ops_events_level_acked_idx" ON "ops_events" USING btree ("level","ackedAt");--> statement-breakpoint
CREATE INDEX "ops_reports_source_received_idx" ON "ops_reports" USING btree ("sourceId","receivedAt");--> statement-breakpoint
CREATE UNIQUE INDEX "ops_services_source_key_idx" ON "ops_services" USING btree ("sourceId","key");--> statement-breakpoint
CREATE UNIQUE INDEX "ops_sources_slug_idx" ON "ops_sources" USING btree ("slug");