import "server-only";

import { eq } from "drizzle-orm";

import { db } from "@/drizzle";
import {
  InboxConversationsTable,
  InboxMessagesTable,
  SettingsTable,
} from "@/drizzle/schema";
import { SYSTEM_SETTING_CODE } from "@/features/system/settings/lib/system-settings-registry";

import { intakeDeps } from "./intake-deps";
import { isSendBurstExceeded } from "./send-burst";
import type { WhatsAppIntakeDeps } from "./whatsapp-intake";
import { recentMessagesQuery } from "./whatsapp-recent";

/**
 * Whether the customer agent answers WhatsApp (setting 00026). On when the
 * row is missing; only an explicit `isActive = false` turns it off.
 */
export async function isAgentOnWhatsAppEnabled(
  database: Pick<typeof db, "select"> = db,
): Promise<boolean> {
  const [row] = await database
    .select({ isActive: SettingsTable.isActive })
    .from(SettingsTable)
    .where(eq(SettingsTable.code, SYSTEM_SETTING_CODE.AGENT_WHATSAPP_ENABLED))
    .limit(1);
  return row?.isActive !== false;
}

export const whatsappIntakeDeps: WhatsAppIntakeDeps = {
  ...intakeDeps,
  loadMessage: async (messageId) => {
    const [row] = await db
      .select({
        id: InboxMessagesTable.id,
        conversationId: InboxMessagesTable.conversationId,
        body: InboxMessagesTable.body,
        createdAt: InboxMessagesTable.createdAt,
        channel: InboxConversationsTable.channel,
        waId: InboxConversationsTable.waId,
        owner: InboxConversationsTable.owner,
      })
      .from(InboxMessagesTable)
      .innerJoin(
        InboxConversationsTable,
        eq(InboxConversationsTable.id, InboxMessagesTable.conversationId),
      )
      .where(eq(InboxMessagesTable.id, messageId))
      .limit(1);
    return row ?? null;
  },
  loadRecent: async (message) => {
    const rows = await recentMessagesQuery(db, message);
    return rows.reverse().map((row) => ({
      text: row.body,
      at: row.createdAt,
      fromCustomer: row.sender === "customer",
    }));
  },
  // Per sender only (the key is a hash of the wa_id); there is no client IP.
  isBurst: (waId) => isSendBurstExceeded(`wa:${waId}`, "unknown"),
  now: () => new Date(),
};
