import {
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

import { UsersTable } from "@/drizzle/schemas/auth/users-table";
import { id } from "@/drizzle/schemas/helpers";

import { LeadsTable } from "./leads-table";

export const inboxChannelValues = ["whatsapp", "web"] as const;
export type InboxChannel = (typeof inboxChannelValues)[number];
export const inboxChannelEnum = pgEnum("inbox_channel", inboxChannelValues);

/** Who answers new customer messages: Hermes (`ai`) or the Gateling team (`human`). */
export const inboxOwnerValues = ["ai", "human"] as const;
export type InboxOwner = (typeof inboxOwnerValues)[number];
export const inboxOwnerEnum = pgEnum("inbox_owner", inboxOwnerValues);

export const inboxStatusValues = ["open", "closed"] as const;
export type InboxStatus = (typeof inboxStatusValues)[number];
export const inboxStatusEnum = pgEnum("inbox_status", inboxStatusValues);

/**
 * One thread per customer per channel. WhatsApp threads are keyed by the
 * customer's `wa_id` (digits, no plus); web threads by the signed-in `userId`.
 * `owner` is the AI/human switch: Hermes only gets forwarded messages while it
 * is `ai`.
 */
export const InboxConversationsTable = pgTable(
  "inbox_conversations",
  {
    id,
    channel: inboxChannelEnum().notNull(),
    /** WhatsApp `wa_id` (e.g. 201123862218). Null for web threads. */
    waId: varchar({ length: 32 }),
    userId: uuid().references(() => UsersTable.id, { onDelete: "set null" }),
    /** Signed anonymous-visitor cookie id; web threads of visitors who are not signed in. */
    visitorId: varchar({ length: 64 }),
    leadId: uuid().references(() => LeadsTable.id, { onDelete: "set null" }),
    contactName: varchar({ length: 255 }),
    owner: inboxOwnerEnum().notNull().default("ai"),
    status: inboxStatusEnum().notNull().default("open"),
    lastMessagePreview: text(),
    lastMessageAt: timestamp({ withTimezone: true }),
    /** Customer's last inbound message; WhatsApp only allows free-form replies for 24h after it. */
    lastInboundAt: timestamp({ withTimezone: true }),
    unreadCount: integer().notNull().default(0),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("inbox_conversations_wa_id_idx").on(table.waId),
    uniqueIndex("inbox_conversations_user_id_web_idx").on(
      table.userId,
      table.channel,
    ),
    uniqueIndex("inbox_conversations_visitor_id_idx").on(table.visitorId),
    index("inbox_conversations_last_message_at_idx").on(table.lastMessageAt),
    index("inbox_conversations_lead_id_idx").on(table.leadId),
  ],
);

export type InboxConversation = typeof InboxConversationsTable.$inferSelect;
export type NewInboxConversation = typeof InboxConversationsTable.$inferInsert;
