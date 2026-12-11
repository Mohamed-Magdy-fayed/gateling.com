import { eq } from "drizzle-orm";

import { db } from "@/drizzle";
import { InboxConversationsTable, InboxMessagesTable } from "@/drizzle/schema";
import { sendWhatsAppText } from "@/integrations/whatsapp/cloud-api";
import { inboxOutboundRequestedEvent, inngest } from "../client";

/** Send an admin's saved reply through the WhatsApp Cloud API and record the outcome. */
export const onInboxOutboundRequested = inngest.createFunction(
  {
    id: "on-inbox-outbound-requested",
    triggers: [inboxOutboundRequestedEvent],
    retries: 2,
  },
  async ({ event, step }) => {
    const message = await step.run("load", () =>
      db.query.InboxMessagesTable.findFirst({
        where: eq(InboxMessagesTable.id, event.data.messageId),
      }),
    );
    if (!message || message.delivery !== "pending")
      return { skipped: "not_pending" };

    const conversation = await db.query.InboxConversationsTable.findFirst({
      where: eq(InboxConversationsTable.id, message.conversationId),
    });
    if (!conversation) return { skipped: "no_conversation" };

    // Web threads have no carrier: the widget reads the row directly.
    if (conversation.channel === "web" || !conversation.waId) {
      await db
        .update(InboxMessagesTable)
        .set({ delivery: "sent" })
        .where(eq(InboxMessagesTable.id, message.id));
      return { channel: "web" };
    }

    const waId = conversation.waId;
    const result = await step.run("send", () =>
      sendWhatsAppText(waId, message.body),
    );
    await step.run("record", () =>
      db
        .update(InboxMessagesTable)
        .set(
          result.ok
            ? { delivery: "sent", waMessageId: result.messageId, error: null }
            : { delivery: "failed", error: result.error.slice(0, 500) },
        )
        .where(eq(InboxMessagesTable.id, message.id)),
    );
    return { sent: result.ok };
  },
);
