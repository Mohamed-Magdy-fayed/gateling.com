import type { RecentMessage } from "../lib/filter";
import {
  type IntakeDeps,
  type IntakeOutcome,
  routeCustomerMessage,
} from "./intake";

/**
 * A stored WhatsApp message from a customer (not the owner) on its way to the
 * in-app agent: the same junk filter, mute and daily limits as the site chat
 * (`routeCustomerMessage`), plus a per-sender burst limit keyed by a hash of
 * the `wa_id`. No Turnstile: WhatsApp has already verified the sender's
 * number. Returns a code only; it runs inside an Inngest step.
 */

export type StoredWhatsAppMessage = {
  id: string;
  conversationId: string;
  body: string;
  createdAt: Date;
  channel: "whatsapp" | "web";
  waId: string | null;
  owner: "ai" | "human";
};

export type WhatsAppIntakeDeps = IntakeDeps & {
  loadMessage: (messageId: string) => Promise<StoredWhatsAppMessage | null>;
  /** The thread's messages before this one, oldest first. */
  loadRecent: (message: StoredWhatsAppMessage) => Promise<RecentMessage[]>;
  /** True when this sender has sent too many messages in the last minute. */
  isBurst: (waId: string) => Promise<boolean>;
  now: () => Date;
};

export type WhatsAppIntakeOutcome =
  | IntakeOutcome["kind"]
  | "missing"
  | "not_whatsapp"
  | "human_owned"
  | "burst";

export async function intakeWhatsAppMessage(
  messageId: string,
  deps: WhatsAppIntakeDeps,
): Promise<{ outcome: WhatsAppIntakeOutcome }> {
  const message = await deps.loadMessage(messageId);
  if (!message) return { outcome: "missing" };
  if (message.channel !== "whatsapp" || !message.waId) {
    return { outcome: "not_whatsapp" };
  }
  // A teammate owns the chat: no welcome, no screening reply, no agent.
  if (message.owner === "human") return { outcome: "human_owned" };

  if (await deps.isBurst(message.waId)) {
    await deps.markScreen(message.id, "burst");
    return { outcome: "burst" };
  }

  const recent = await deps.loadRecent(message);
  const result = await routeCustomerMessage(
    {
      conversationId: message.conversationId,
      messageId: message.id,
      channel: "whatsapp",
      senderId: message.waId,
      text: message.body,
      recent,
      now: deps.now(),
    },
    deps,
  );
  return { outcome: result.kind };
}
