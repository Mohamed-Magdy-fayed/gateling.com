import { eq } from "drizzle-orm";

import { db } from "@/drizzle";
import { InboxConversationsTable, InboxMessagesTable } from "@/drizzle/schema";
import {
  describeSendFailure,
  sendWhatsAppText,
} from "@/integrations/whatsapp/cloud-api";
import { inboxOutboundRequestedEvent, inngest } from "../client";

/** Stored on an agent reply that was not sent because a teammate took the chat over. */
export const TAKEN_OVER_ERROR = "taken_over";

/**
 * True when the reply is the agent's and a teammate owns the chat now: the
 * takeover happened after the reply was written, so it must not go out.
 * Teammates' own replies (`admin`) always go.
 */
export function isTakenOver(
  sender: "customer" | "ai" | "admin",
  owner: "ai" | "human",
): boolean {
  return sender === "ai" && owner === "human";
}

/**
 * Send a saved reply (an admin's, or the in-app agent's) through the WhatsApp
 * Cloud API and record the outcome. A failure is stored on the message as
 * `<Meta code>: <message>` (e.g. `131047: Re-engagement message` outside the
 * 24-hour window) and logged with the code; it is not retried by throwing,
 * since Meta's answer will not change. Step results hold ids and codes only,
 * never the message text or the customer's number. An agent reply whose chat
 * a teammate took over meanwhile is not sent: it is marked failed with
 * `taken_over` (checked before the channel branch and again right before
 * the Cloud API call).
 */
export const onInboxOutboundRequested = inngest.createFunction(
  {
    id: "on-inbox-outbound-requested",
    triggers: [inboxOutboundRequestedEvent],
    retries: 2,
  },
  async ({ event, step }) => {
    // The takeover verdict is taken inside the step, so a replay after the
    // send cannot re-judge it and mark a sent reply as not sent.
    const pending = await step.run("load", async () => {
      const [message] = await db
        .select({
          id: InboxMessagesTable.id,
          delivery: InboxMessagesTable.delivery,
          conversationId: InboxMessagesTable.conversationId,
          sender: InboxMessagesTable.sender,
          owner: InboxConversationsTable.owner,
        })
        .from(InboxMessagesTable)
        .innerJoin(
          InboxConversationsTable,
          eq(InboxConversationsTable.id, InboxMessagesTable.conversationId),
        )
        .where(eq(InboxMessagesTable.id, event.data.messageId))
        .limit(1);
      if (!message) return null;
      return {
        id: message.id,
        delivery: message.delivery,
        conversationId: message.conversationId,
        takenOver: isTakenOver(message.sender, message.owner),
      };
    });
    if (!pending || pending.delivery !== "pending")
      return { skipped: "not_pending" };

    const conversation = await db.query.InboxConversationsTable.findFirst({
      where: eq(InboxConversationsTable.id, pending.conversationId),
      columns: { channel: true, waId: true },
    });
    if (!conversation) return { skipped: "no_conversation" };

    if (pending.takenOver) {
      await step.run("record-taken-over", () =>
        db
          .update(InboxMessagesTable)
          .set({ delivery: "failed", error: TAKEN_OVER_ERROR })
          .where(eq(InboxMessagesTable.id, pending.id)),
      );
      console.info("[inbox] agent reply not sent", {
        messageId: pending.id,
        code: TAKEN_OVER_ERROR,
      });
      return { sent: false, code: TAKEN_OVER_ERROR };
    }

    // Web threads have no carrier: the widget reads the row directly.
    if (conversation.channel === "web" || !conversation.waId) {
      await db
        .update(InboxMessagesTable)
        .set({ delivery: "sent" })
        .where(eq(InboxMessagesTable.id, pending.id));
      return { channel: "web" };
    }

    const waId = conversation.waId;
    const result = await step.run("send", async () => {
      const [message] = await db
        .select({
          body: InboxMessagesTable.body,
          sender: InboxMessagesTable.sender,
          owner: InboxConversationsTable.owner,
        })
        .from(InboxMessagesTable)
        .innerJoin(
          InboxConversationsTable,
          eq(InboxConversationsTable.id, InboxMessagesTable.conversationId),
        )
        .where(eq(InboxMessagesTable.id, pending.id))
        .limit(1);
      if (!message) return { ok: false as const, code: null, error: "missing" };
      // Again right before sending: the takeover may land between the steps.
      if (isTakenOver(message.sender, message.owner)) {
        return { ok: false as const, code: null, error: TAKEN_OVER_ERROR };
      }
      const sent = await sendWhatsAppText(waId, message.body);
      return sent.ok
        ? { ok: true as const, messageId: sent.messageId }
        : {
            ok: false as const,
            code: sent.code ?? null,
            error: describeSendFailure(sent).slice(0, 500),
          };
    });

    await step.run("record", () =>
      db
        .update(InboxMessagesTable)
        .set(
          result.ok
            ? { delivery: "sent", waMessageId: result.messageId, error: null }
            : { delivery: "failed", error: result.error },
        )
        .where(eq(InboxMessagesTable.id, pending.id)),
    );
    if (!result.ok) {
      console.warn("[inbox] whatsapp send failed", {
        messageId: pending.id,
        code: result.code,
      });
      return { sent: false, code: result.code };
    }
    return { sent: true };
  },
);
