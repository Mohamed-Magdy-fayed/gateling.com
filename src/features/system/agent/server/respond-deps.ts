import "server-only";

import { desc, eq } from "drizzle-orm";

import { db } from "@/drizzle";
import { InboxConversationsTable, InboxMessagesTable } from "@/drizzle/schema";

import {
  chargeExtraModelCalls,
  claimLimitNotice,
  getAgentLimits,
  reserveModelCall,
} from "../lib/limits";
import { claimBusyNotice, getBusyNoticeAfterMs } from "./busy-notice";
import type { AgentConversation, RespondDeps } from "./respond";
import { storeAgentReply } from "./store-reply";
import { runAgentTurn } from "./turn";

async function loadConversation(id: string): Promise<AgentConversation | null> {
  const [conversation] = await db
    .select({
      id: InboxConversationsTable.id,
      channel: InboxConversationsTable.channel,
      owner: InboxConversationsTable.owner,
      waId: InboxConversationsTable.waId,
      userId: InboxConversationsTable.userId,
      visitorId: InboxConversationsTable.visitorId,
    })
    .from(InboxConversationsTable)
    .where(eq(InboxConversationsTable.id, id))
    .limit(1);
  if (!conversation) return null;
  const [last] = await db
    .select({
      body: InboxMessagesTable.body,
      sender: InboxMessagesTable.sender,
    })
    .from(InboxMessagesTable)
    .where(eq(InboxMessagesTable.conversationId, id))
    .orderBy(desc(InboxMessagesTable.createdAt))
    .limit(1);
  return {
    ...conversation,
    lastCustomerText: last?.sender === "customer" ? last.body : null,
  };
}

export const respondDeps: RespondDeps = {
  loadConversation,
  getLimits: () => getAgentLimits(db),
  reserve: reserveModelCall,
  claimNotice: claimLimitNotice,
  runTurn: runAgentTurn,
  claimBusyNotice,
  getBusyNoticeAfterMs: () => getBusyNoticeAfterMs(db),
  chargeExtra: chargeExtraModelCalls,
  storeReply: storeAgentReply,
  now: () => new Date(),
};
