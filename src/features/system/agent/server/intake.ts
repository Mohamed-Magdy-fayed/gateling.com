import {
  type RecentMessage,
  type ScreenResult,
  screenMessage,
} from "../lib/filter";
import type { AgentLimits, StrikeResult } from "../lib/limits";
import { detectLocale, pick, WELCOME } from "../lib/replies";

/**
 * What happens to a customer message after it is stored, before any model
 * call: the junk filter decides, and only a message that passes (from a sender
 * who is not muted) wakes the agent. Channel-agnostic: the web router calls
 * it now and the WhatsApp ingest calls it in the next increment.
 */

export type IntakeMessage = {
  conversationId: string;
  messageId: string;
  channel: "whatsapp" | "web";
  /** WhatsApp `wa_id`, or the visitor id / user id of a web chat. */
  senderId: string;
  text: string;
  /** The thread's messages before this one, oldest first. */
  recent: RecentMessage[];
  now: Date;
};

export type IntakeOutcome =
  | { kind: "welcome" }
  | { kind: "drop"; reason: string }
  | { kind: "strike"; reason: string; muted: boolean }
  | { kind: "muted" }
  | { kind: "queued" };

export type IntakeDeps = {
  screen: (text: string, recent: RecentMessage[], now: Date) => ScreenResult;
  getLimits: () => Promise<AgentLimits>;
  addStrike: (senderId: string, limits: AgentLimits) => Promise<StrikeResult>;
  isMuted: (senderId: string) => Promise<boolean>;
  markScreen: (messageId: string, screen: string) => Promise<void>;
  storeReply: (
    conversationId: string,
    body: string,
    channel: "whatsapp" | "web",
  ) => Promise<void>;
  enqueueAgent: (conversationId: string) => Promise<void>;
};

export async function routeCustomerMessage(
  message: IntakeMessage,
  deps: IntakeDeps,
): Promise<IntakeOutcome> {
  const result = deps.screen(message.text, message.recent, message.now);

  switch (result.kind) {
    case "welcome": {
      const body = pick(WELCOME, detectLocale(message.text));
      await deps.storeReply(message.conversationId, body, message.channel);
      return { kind: "welcome" };
    }
    case "drop":
      await deps.markScreen(message.messageId, result.reason);
      return { kind: "drop", reason: result.reason };
    case "strike": {
      await deps.markScreen(message.messageId, result.reason);
      const strike = await deps.addStrike(
        message.senderId,
        await deps.getLimits(),
      );
      return { kind: "strike", reason: result.reason, muted: strike.muted };
    }
    case "pass": {
      if (await deps.isMuted(message.senderId)) {
        await deps.markScreen(message.messageId, "muted");
        return { kind: "muted" };
      }
      await deps.enqueueAgent(message.conversationId);
      return { kind: "queued" };
    }
  }
}
