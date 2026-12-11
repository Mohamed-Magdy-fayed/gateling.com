import {
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

import { id } from "@/drizzle/schemas/helpers";

import { InboxConversationsTable } from "./inbox-conversations-table";

export const inboxDirectionValues = ["inbound", "outbound"] as const;
export type InboxDirection = (typeof inboxDirectionValues)[number];
export const inboxDirectionEnum = pgEnum(
  "inbox_direction",
  inboxDirectionValues,
);

/** `customer` wrote it; `ai` is Hermes (or the web assistant); `admin` is a Gateling teammate. */
export const inboxSenderValues = ["customer", "ai", "admin"] as const;
export type InboxSender = (typeof inboxSenderValues)[number];
export const inboxSenderEnum = pgEnum("inbox_sender", inboxSenderValues);

export const inboxDeliveryValues = [
  "pending",
  "sent",
  "delivered",
  "read",
  "failed",
  "received",
] as const;
export type InboxDelivery = (typeof inboxDeliveryValues)[number];
export const inboxDeliveryEnum = pgEnum("inbox_delivery", inboxDeliveryValues);

export const InboxMessagesTable = pgTable(
  "inbox_messages",
  {
    id,
    conversationId: uuid()
      .notNull()
      .references(() => InboxConversationsTable.id, { onDelete: "cascade" }),
    direction: inboxDirectionEnum().notNull(),
    sender: inboxSenderEnum().notNull(),
    body: text().notNull(),
    delivery: inboxDeliveryEnum().notNull().default("pending"),
    /** WhatsApp `wamid`; unique so a replayed webhook never double-inserts. */
    waMessageId: varchar({ length: 191 }).unique(),
    error: text(),
    /** Why the agent's filter did not answer: a drop or strike reason, or `muted`. Null when it passed. */
    screen: varchar({ length: 32 }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("inbox_messages_conversation_created_idx").on(
      table.conversationId,
      table.createdAt,
    ),
  ],
);

export type InboxMessage = typeof InboxMessagesTable.$inferSelect;
export type NewInboxMessage = typeof InboxMessagesTable.$inferInsert;
