import "server-only";

import { recordAgentMessage } from "@/features/system/inbox/server/service";
import { inboxOutboundRequestedEvent } from "@/integrations/inngest/client";
import { sendEventSafely } from "@/integrations/inngest/send";

/**
 * Stores an agent reply in the thread and, for WhatsApp, hands it to the
 * Cloud API sender (`inbox/outbound.requested`). Web replies need no
 * delivery: the widget polls the thread.
 */
export async function storeAgentReply(
  conversationId: string,
  body: string,
  channel: "whatsapp" | "web",
): Promise<void> {
  const { id } = await recordAgentMessage({ conversationId, body, channel });
  if (channel === "whatsapp") {
    await sendEventSafely(inboxOutboundRequestedEvent.create({ messageId: id }), {
      messageId: id,
    });
  }
}
