import {
  decideAgentTurn,
  performAgentTurn,
} from "@/features/system/agent/server/respond";
import { respondDeps } from "@/features/system/agent/server/respond-deps";
import { agentMessageReceivedEvent, inngest } from "../client";

/**
 * Answer a customer message that passed the junk filter. Debounced per
 * conversation, so a burst of messages becomes one model turn that reads the
 * whole burst. The decision and the turn are separate steps: if storing the
 * reply fails and retries, the model is not called (and charged) again.
 * Step results hold codes and ids only, never message text.
 */
export const onAgentMessageReceived = inngest.createFunction(
  {
    id: "on-agent-message-received",
    triggers: [agentMessageReceivedEvent],
    // 4 s: long enough to gather a visitor's split messages into one turn,
    // short enough that the reply does not feel slow (10 s until 2026-12-15).
    debounce: { key: "event.data.conversationId", period: "4s" },
    // One turn per conversation at a time: a burst that outlasts the
    // debounce must not run two model turns that answer the same messages.
    concurrency: { key: "event.data.conversationId", limit: 1 },
    retries: 1,
  },
  async ({ event, step }) => {
    const { conversationId } = event.data;

    const decision = await step.run("decide", () =>
      decideAgentTurn(conversationId, respondDeps),
    );
    if (decision.action === "skip") {
      console.info("[agent] skipped", { conversationId, reason: decision.reason });
      return { skipped: decision.reason };
    }

    const outcome = await step.run("answer", () =>
      performAgentTurn(conversationId, decision, respondDeps),
    );
    console.info("[agent] answered", { conversationId, ...outcome });
    return outcome;
  },
);
