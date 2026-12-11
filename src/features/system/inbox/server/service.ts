import { and, eq, sql } from "drizzle-orm";

import { db } from "@/drizzle";
import {
  InboxConversationsTable,
  InboxMessagesTable,
  LeadsTable,
} from "@/drizzle/schema";
import { phoneMatchTail } from "@/lib/phone";
import type { ParsedInbound, ParsedStatus } from "./parse-delivery";
import { leadPhoneTailMatches } from "./phone-match";

const PREVIEW_LENGTH = 140;

export function previewOf(body: string): string {
  return body.length > PREVIEW_LENGTH
    ? `${body.slice(0, PREVIEW_LENGTH)}…`
    : body;
}

/**
 * Find the lead a phone number belongs to. Leads store phones as typed
 * ("0112 386 2218", "+20 11 2386 2218"), so match on the last ten digits.
 */
export async function findLeadIdByPhone(waId: string): Promise<string | null> {
  const tail = phoneMatchTail(waId);
  if (!tail) return null;
  const [row] = await db
    .select({ id: LeadsTable.id })
    .from(LeadsTable)
    .where(leadPhoneTailMatches(tail))
    .limit(1);
  return row?.id ?? null;
}

export type IngestedInbound = {
  conversationId: string;
  owner: "ai" | "human";
  messageInserted: boolean;
  /** The stored row's id; null when the wamid was already stored (a Meta retry). */
  messageId: string | null;
};

/** Store one customer WhatsApp message; idempotent on the wamid. */
export async function ingestInbound(
  message: ParsedInbound,
): Promise<IngestedInbound> {
  const existing = await db.query.InboxConversationsTable.findFirst({
    where: eq(InboxConversationsTable.waId, message.waId),
  });

  const conversation =
    existing ??
    (
      await db
        .insert(InboxConversationsTable)
        .values({
          channel: "whatsapp",
          waId: message.waId,
          contactName: message.contactName,
          leadId: await findLeadIdByPhone(message.waId),
        })
        .onConflictDoNothing({ target: InboxConversationsTable.waId })
        .returning()
    )[0] ??
    (await db.query.InboxConversationsTable.findFirst({
      where: eq(InboxConversationsTable.waId, message.waId),
    }));
  if (!conversation) throw new Error("Could not resolve inbox conversation");

  const leadId = conversation.leadId ?? (await findLeadIdByPhone(message.waId));

  // One transaction: if the conversation update fails, the message insert is
  // rolled back too, so the retried step inserts (and routes) it again
  // instead of seeing it as an already-stored Meta retry.
  const inserted = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(InboxMessagesTable)
      .values({
        conversationId: conversation.id,
        direction: "inbound",
        sender: "customer",
        body: message.body,
        delivery: "received",
        waMessageId: message.waMessageId,
        createdAt: message.sentAt,
      })
      .onConflictDoNothing({ target: InboxMessagesTable.waMessageId })
      .returning({ id: InboxMessagesTable.id });
    if (!row) return null;

    await tx
      .update(InboxConversationsTable)
      .set({
        lastMessagePreview: previewOf(message.body),
        lastMessageAt: message.sentAt,
        lastInboundAt: message.sentAt,
        unreadCount: sql`${InboxConversationsTable.unreadCount} + 1`,
        status: "open",
        contactName: conversation.contactName ?? message.contactName,
        leadId,
      })
      .where(eq(InboxConversationsTable.id, conversation.id));
    return row;
  });

  return {
    conversationId: conversation.id,
    owner: conversation.owner,
    messageInserted: Boolean(inserted),
    messageId: inserted?.id ?? null,
  };
}

/** Apply a delivery receipt to the message it is about, never moving a status backwards. */
export async function applyStatus(status: ParsedStatus): Promise<void> {
  const rank = { pending: 0, sent: 1, delivered: 2, read: 3 } as const;
  const message = await db.query.InboxMessagesTable.findFirst({
    where: eq(InboxMessagesTable.waMessageId, status.waMessageId),
    columns: { id: true, delivery: true },
  });
  if (!message) return;
  if (status.status !== "failed") {
    const current = rank[message.delivery as keyof typeof rank];
    if (current !== undefined && current >= rank[status.status]) return;
  }
  await db
    .update(InboxMessagesTable)
    .set({ delivery: status.status, error: status.error })
    .where(eq(InboxMessagesTable.id, message.id));
}

/** Record a message Hermes sent on its own (it replies via the Cloud API directly). */
export async function recordAiOutbound({
  waId,
  body,
  waMessageId,
}: {
  waId: string;
  body: string;
  waMessageId?: string;
}): Promise<boolean> {
  const conversation = await db.query.InboxConversationsTable.findFirst({
    where: and(
      eq(InboxConversationsTable.waId, waId),
      eq(InboxConversationsTable.channel, "whatsapp"),
    ),
    columns: { id: true },
  });
  if (!conversation) return false;
  const [inserted] = await db
    .insert(InboxMessagesTable)
    .values({
      conversationId: conversation.id,
      direction: "outbound",
      sender: "ai",
      body,
      delivery: "sent",
      waMessageId: waMessageId ?? null,
    })
    .onConflictDoNothing({ target: InboxMessagesTable.waMessageId })
    .returning({ id: InboxMessagesTable.id });
  if (inserted) {
    await db
      .update(InboxConversationsTable)
      .set({ lastMessagePreview: previewOf(body), lastMessageAt: new Date() })
      .where(eq(InboxConversationsTable.id, conversation.id));
  }
  return Boolean(inserted);
}

/** Store one message a signed-in or anonymous visitor wrote in the site widget. */
export async function recordWebCustomerMessage({
  conversationId,
  body,
}: {
  conversationId: string;
  body: string;
}): Promise<{ id: string }> {
  const now = new Date();
  const [message] = await db
    .insert(InboxMessagesTable)
    .values({
      conversationId,
      direction: "inbound",
      sender: "customer",
      body,
      delivery: "received",
      createdAt: now,
    })
    .returning({ id: InboxMessagesTable.id });
  await db
    .update(InboxConversationsTable)
    .set({
      lastMessagePreview: previewOf(body),
      lastMessageAt: now,
      lastInboundAt: now,
      unreadCount: sql`${InboxConversationsTable.unreadCount} + 1`,
      status: "open",
    })
    .where(eq(InboxConversationsTable.id, conversationId));
  return message;
}

/** Record why the agent's filter did not answer a message (drop/strike reason or `muted`). */
export async function markMessageScreen(
  messageId: string,
  screen: string,
): Promise<void> {
  await db
    .update(InboxMessagesTable)
    .set({ screen: screen.slice(0, 32) })
    .where(eq(InboxMessagesTable.id, messageId));
}

/**
 * Store a reply the in-app agent produced. Web replies are visible to the
 * widget's poll as soon as they are stored (`sent`); WhatsApp replies are
 * `pending` until the Cloud API sender delivers them.
 */
export async function recordAgentMessage({
  conversationId,
  body,
  channel,
}: {
  conversationId: string;
  body: string;
  channel: "whatsapp" | "web";
}): Promise<{ id: string }> {
  const [message] = await db
    .insert(InboxMessagesTable)
    .values({
      conversationId,
      direction: "outbound",
      sender: "ai",
      body,
      delivery: channel === "web" ? "sent" : "pending",
    })
    .returning({ id: InboxMessagesTable.id });
  await db
    .update(InboxConversationsTable)
    .set({ lastMessagePreview: previewOf(body), lastMessageAt: new Date() })
    .where(eq(InboxConversationsTable.id, conversationId));
  return message;
}
