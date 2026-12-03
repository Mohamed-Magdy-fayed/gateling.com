CREATE TYPE "public"."inbox_channel" AS ENUM('whatsapp', 'web');--> statement-breakpoint
CREATE TYPE "public"."inbox_owner" AS ENUM('ai', 'human');--> statement-breakpoint
CREATE TYPE "public"."inbox_status" AS ENUM('open', 'closed');--> statement-breakpoint
CREATE TYPE "public"."inbox_delivery" AS ENUM('pending', 'sent', 'delivered', 'read', 'failed', 'received');--> statement-breakpoint
CREATE TYPE "public"."inbox_direction" AS ENUM('inbound', 'outbound');--> statement-breakpoint
CREATE TYPE "public"."inbox_sender" AS ENUM('customer', 'ai', 'admin');--> statement-breakpoint
CREATE TABLE "inbox_conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"channel" "inbox_channel" NOT NULL,
	"waId" varchar(32),
	"userId" uuid,
	"leadId" uuid,
	"contactName" varchar(255),
	"owner" "inbox_owner" DEFAULT 'ai' NOT NULL,
	"status" "inbox_status" DEFAULT 'open' NOT NULL,
	"lastMessagePreview" text,
	"lastMessageAt" timestamp with time zone,
	"lastInboundAt" timestamp with time zone,
	"unreadCount" integer DEFAULT 0 NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "inbox_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversationId" uuid NOT NULL,
	"direction" "inbox_direction" NOT NULL,
	"sender" "inbox_sender" NOT NULL,
	"body" text NOT NULL,
	"delivery" "inbox_delivery" DEFAULT 'pending' NOT NULL,
	"waMessageId" varchar(191),
	"error" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inbox_messages_waMessageId_unique" UNIQUE("waMessageId")
);
--> statement-breakpoint
ALTER TABLE "inbox_conversations" ADD CONSTRAINT "inbox_conversations_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbox_conversations" ADD CONSTRAINT "inbox_conversations_leadId_leads_id_fk" FOREIGN KEY ("leadId") REFERENCES "public"."leads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbox_messages" ADD CONSTRAINT "inbox_messages_conversationId_inbox_conversations_id_fk" FOREIGN KEY ("conversationId") REFERENCES "public"."inbox_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "inbox_conversations_wa_id_idx" ON "inbox_conversations" USING btree ("waId");--> statement-breakpoint
CREATE UNIQUE INDEX "inbox_conversations_user_id_web_idx" ON "inbox_conversations" USING btree ("userId","channel");--> statement-breakpoint
CREATE INDEX "inbox_conversations_last_message_at_idx" ON "inbox_conversations" USING btree ("lastMessageAt");--> statement-breakpoint
CREATE INDEX "inbox_conversations_lead_id_idx" ON "inbox_conversations" USING btree ("leadId");--> statement-breakpoint
CREATE INDEX "inbox_messages_conversation_created_idx" ON "inbox_messages" USING btree ("conversationId","createdAt");