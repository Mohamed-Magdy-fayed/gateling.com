import { and, desc, eq, lt, ne } from "drizzle-orm";

import { InboxMessagesTable } from "@/drizzle/schema";
import type { Executor } from "@/features/system/sales/server/recompute";

import type { StoredWhatsAppMessage } from "./whatsapp-intake";

/** Earlier messages the junk filter compares a new message against (same as the web chat). */
export const RECENT_LIMIT = 50;

/**
 * The thread's messages strictly before this one, newest first (built, not
 * run). Strictly earlier (`<`), not `<=`: WhatsApp timestamps are whole
 * seconds, so two identical messages in the same second would otherwise each
 * see the other as an earlier repeat and both be dropped.
 */
export function recentMessagesQuery(
  database: Executor,
  message: Pick<StoredWhatsAppMessage, "id" | "conversationId" | "createdAt">,
) {
  return database
    .select({
      sender: InboxMessagesTable.sender,
      body: InboxMessagesTable.body,
      createdAt: InboxMessagesTable.createdAt,
    })
    .from(InboxMessagesTable)
    .where(
      and(
        eq(InboxMessagesTable.conversationId, message.conversationId),
        ne(InboxMessagesTable.id, message.id),
        lt(InboxMessagesTable.createdAt, message.createdAt),
      ),
    )
    .orderBy(desc(InboxMessagesTable.createdAt))
    .limit(RECENT_LIMIT);
}
