import { desc, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/drizzle";
import {
  InboxConversationsTable,
  InboxMessagesTable,
  UsersTable,
} from "@/drizzle/schema";
import { env } from "@/env/server";
import { previewOf } from "@/features/system/inbox/server/service";
import { sendWhatsAppText } from "@/integrations/whatsapp/cloud-api";
import {
  inboxOutboundRequestedEvent,
  inboxWebMessageEvent,
  inngest,
} from "../client";

const HERMES_TIMEOUT_MS = 45_000;
const HISTORY_LIMIT = 20;
const WEB_FALLBACK_REPLY =
  "Thanks for writing to Gateling. Our team will reply here shortly. / شكراً لتواصلك مع جيتلينج، سيرد عليك فريقنا هنا قريباً.";

const hermesReplySchema = z.object({ reply: z.string().min(1).max(4000) });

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

/** Let the AI answer a signed-in visitor, unless a human has taken the chat over. */
export const onInboxWebMessage = inngest.createFunction(
  {
    id: "on-inbox-web-message",
    triggers: [inboxWebMessageEvent],
    retries: 1,
  },
  async ({ event, step }) => {
    const conversation = await db.query.InboxConversationsTable.findFirst({
      where: eq(InboxConversationsTable.id, event.data.conversationId),
    });
    if (!conversation) return { skipped: "no_conversation" };
    if (conversation.owner === "human") return { skipped: "human_owned" };

    const user = conversation.userId
      ? await db.query.UsersTable.findFirst({
          where: eq(UsersTable.id, conversation.userId),
          columns: { name: true, email: true },
        })
      : null;

    const history = await db.query.InboxMessagesTable.findMany({
      where: eq(InboxMessagesTable.conversationId, conversation.id),
      orderBy: desc(InboxMessagesTable.createdAt),
      limit: HISTORY_LIMIT,
      columns: { sender: true, body: true },
    });
    history.reverse();

    const reply = await step.run("ask-hermes", async (): Promise<string> => {
      if (!env.HERMES_WEB_CHAT_URL) return WEB_FALLBACK_REPLY;
      const res = await fetch(env.HERMES_WEB_CHAT_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(env.HERMES_WEB_CHAT_TOKEN
            ? { authorization: `Bearer ${env.HERMES_WEB_CHAT_TOKEN}` }
            : {}),
        },
        body: JSON.stringify({
          conversationId: conversation.id,
          user: user ? { name: user.name, email: user.email } : null,
          history,
        }),
        signal: AbortSignal.timeout(HERMES_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`Hermes answered ${res.status}`);
      const parsed = hermesReplySchema.safeParse(await res.json());
      if (!parsed.success)
        throw new Error("Hermes reply had an unexpected shape");
      return parsed.data.reply;
    });

    await step.run("store-reply", async () => {
      await db.insert(InboxMessagesTable).values({
        conversationId: conversation.id,
        direction: "outbound",
        sender: "ai",
        body: reply,
        delivery: "sent",
      });
      await db
        .update(InboxConversationsTable)
        .set({
          lastMessagePreview: previewOf(reply),
          lastMessageAt: new Date(),
        })
        .where(eq(InboxConversationsTable.id, conversation.id));
    });
    return { replied: true };
  },
);
