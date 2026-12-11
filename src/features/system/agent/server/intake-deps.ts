import "server-only";

import { db } from "@/drizzle";
import { markMessageScreen } from "@/features/system/inbox/server/service";
import { agentMessageReceivedEvent } from "@/integrations/inngest/client";
import { sendEventSafely } from "@/integrations/inngest/send";

import { screenMessage } from "../lib/filter";
import { addStrike, getAgentLimits, isMuted } from "../lib/limits";
import type { IntakeDeps } from "./intake";
import { storeAgentReply } from "./store-reply";

export const intakeDeps: IntakeDeps = {
  screen: screenMessage,
  getLimits: () => getAgentLimits(db),
  addStrike,
  isMuted,
  markScreen: markMessageScreen,
  storeReply: storeAgentReply,
  enqueueAgent: async (conversationId) => {
    await sendEventSafely(agentMessageReceivedEvent.create({ conversationId }), {
      conversationId,
    });
  },
};
