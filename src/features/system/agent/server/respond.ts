import type { AgentLimits, ModelCallDecision } from "../lib/limits";
import {
  type AgentLocale,
  BUSY,
  detectLocale,
  OVER_BUDGET,
  pick,
} from "../lib/replies";
import type { AgentTurnResult } from "./turn";

/**
 * The decisions of the Inngest job that answers a customer message, kept free
 * of Inngest and the database so each branch is testable. Two phases, so the
 * model call is not repeated when only the storing fails:
 *
 * 1. `decideAgentTurn` — is the agent allowed to answer, and does it have
 *    budget? Reserves one model call. Returns codes only.
 * 2. `performAgentTurn` — run the model (or send the budget notice), charge
 *    calls beyond the one reserved, store the reply.
 *
 * Logs carry codes, ids and lengths only; never message text or phone numbers.
 */

export type AgentConversation = {
  id: string;
  channel: "whatsapp" | "web";
  owner: "ai" | "human";
  waId: string | null;
  userId: string | null;
  visitorId: string | null;
  /** The customer's latest message, only used to pick the reply language. */
  lastCustomerText: string | null;
};

export type SkipReason =
  | "no_conversation"
  | "human_owned"
  | "no_sender"
  | "muted"
  | "notice_already_sent";

export type AgentDecision =
  | { action: "skip"; reason: SkipReason }
  | { action: "notice"; senderId: string; channel: "whatsapp" | "web" }
  | { action: "turn"; senderId: string; channel: "whatsapp" | "web" };

export type RespondDeps = {
  loadConversation: (id: string) => Promise<AgentConversation | null>;
  getLimits: () => Promise<AgentLimits>;
  reserve: (
    senderId: string,
    limits: AgentLimits,
    now: Date,
  ) => Promise<ModelCallDecision>;
  claimNotice: (senderId: string, now: Date) => Promise<boolean>;
  runTurn: (input: { conversationId: string }) => Promise<AgentTurnResult>;
  /**
   * True when this chat may get a busy notice now; false when one went out
   * recently (or the check is down). Makes the notice safe across retries.
   */
  claimBusyNotice: (conversationId: string) => Promise<boolean>;
  /** How long a model turn may run before the busy notice (setting 00027); 0 turns it off. */
  getBusyNoticeAfterMs: () => Promise<number>;
  chargeExtra: (senderId: string, count: number, now: Date) => Promise<void>;
  storeReply: (
    conversationId: string,
    body: string,
    channel: "whatsapp" | "web",
  ) => Promise<void>;
  now: () => Date;
};

/** WhatsApp senders are the `wa_id`; web senders the visitor id, or the user id once signed in. */
export function senderIdOf(conversation: AgentConversation): string | null {
  return conversation.channel === "whatsapp"
    ? conversation.waId
    : (conversation.userId ?? conversation.visitorId);
}

export async function decideAgentTurn(
  conversationId: string,
  deps: RespondDeps,
): Promise<AgentDecision> {
  const conversation = await deps.loadConversation(conversationId);
  if (!conversation) return { action: "skip", reason: "no_conversation" };
  // A teammate took the chat over: the agent stays silent (story 7).
  if (conversation.owner === "human") {
    return { action: "skip", reason: "human_owned" };
  }
  const senderId = senderIdOf(conversation);
  if (!senderId) return { action: "skip", reason: "no_sender" };

  const now = deps.now();
  const decision = await deps.reserve(senderId, await deps.getLimits(), now);
  if (decision.allowed) {
    return { action: "turn", senderId, channel: conversation.channel };
  }
  if (decision.reason === "muted") return { action: "skip", reason: "muted" };

  // Over a daily budget: one fixed notice per sender per Cairo day, no model.
  return (await deps.claimNotice(senderId, now))
    ? { action: "notice", senderId, channel: conversation.channel }
    : { action: "skip", reason: "notice_already_sent" };
}

export type AgentOutcome =
  | { replied: false; reason: string }
  | { replied: true; kind: "notice" | "turn"; extraCalls: number };

export async function performAgentTurn(
  conversationId: string,
  decision: Extract<AgentDecision, { action: "notice" | "turn" }>,
  deps: RespondDeps,
): Promise<AgentOutcome> {
  // Re-read the owner right before answering: a teammate may have taken the
  // chat over during the debounce or since the decide step. The reserved
  // call stays spent; that is cheaper than a reply the teammate did not want.
  const conversation = await deps.loadConversation(conversationId);
  if (!conversation) return { replied: false, reason: "no_conversation" };
  if (conversation.owner === "human") {
    return { replied: false, reason: "human_owned" };
  }

  if (decision.action === "notice") {
    const locale = detectLocale(conversation.lastCustomerText ?? "");
    await deps.storeReply(
      conversationId,
      pick(OVER_BUDGET, locale),
      decision.channel,
    );
    return { replied: true, kind: "notice", extraCalls: 0 };
  }

  const result = await runTurnWithBusyNotice(
    conversationId,
    decision.channel,
    detectLocale(conversation.lastCustomerText ?? ""),
    deps,
  );
  // One call was reserved up front; a repair retry or a second call is charged now.
  const extraCalls = Math.max(0, result.calls.length - 1);
  await deps.chargeExtra(decision.senderId, extraCalls, deps.now());

  if (result.reply === null) {
    return { replied: false, reason: result.outcome };
  }
  await deps.storeReply(conversationId, result.reply, decision.channel);
  return { replied: true, kind: "turn", extraCalls };
}

/**
 * Runs the model turn. When it is still running after the busy-notice delay
 * (a slow or busy free model, or a fallback), the customer gets the fixed
 * busy notice once, then the real reply when it is ready. A failed notice
 * never fails the turn.
 */
async function runTurnWithBusyNotice(
  conversationId: string,
  channel: "whatsapp" | "web",
  locale: AgentLocale,
  deps: RespondDeps,
): Promise<AgentTurnResult> {
  const turn = deps.runTurn({ conversationId });
  const afterMs = await deps.getBusyNoticeAfterMs().catch(() => 0);
  if (afterMs <= 0) return turn;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<"slow">((resolve) => {
    timer = setTimeout(() => resolve("slow"), afterMs);
  });
  try {
    const first = await Promise.race([turn, slow]);
    if (first === "slow") {
      try {
        if (await deps.claimBusyNotice(conversationId)) {
          await deps.storeReply(conversationId, pick(BUSY, locale), channel);
          console.info("[agent] busy notice sent", { conversationId });
        }
      } catch (error) {
        console.error("[agent] busy notice failed", error);
      }
    }
    return await turn;
  } finally {
    clearTimeout(timer);
  }
}
