ALTER TABLE "inbox_conversations" ADD COLUMN "visitorId" varchar(64);--> statement-breakpoint
ALTER TABLE "inbox_messages" ADD COLUMN "screen" varchar(32);--> statement-breakpoint
CREATE UNIQUE INDEX "inbox_conversations_visitor_id_idx" ON "inbox_conversations" USING btree ("visitorId");