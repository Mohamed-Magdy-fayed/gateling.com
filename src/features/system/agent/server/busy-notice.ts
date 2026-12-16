import "server-only";

import { eq } from "drizzle-orm";

import type { db } from "@/drizzle";
import { SettingsTable } from "@/drizzle/schema";
import {
  DEFAULT_AGENT_BUSY_NOTICE_SECONDS,
  SYSTEM_SETTING_CODE,
} from "@/features/system/settings/lib/system-settings-registry";
import { redisClient } from "@/integrations/redis";

/** The busy-notice delay when the setting is missing or unreadable. */
export const BUSY_NOTICE_AFTER_MS = DEFAULT_AGENT_BUSY_NOTICE_SECONDS * 1000;
/** A typo like 9999 should not silence the notice for hours. */
const MAX_BUSY_NOTICE_SECONDS = 120;

/**
 * Setting 00027 in milliseconds: how long a model turn may run before the
 * customer gets the busy notice. 0 turns the notice off. Before 2026-12-16
 * this was a fixed 6 s, which often sent the notice right before the reply.
 */
export function busyNoticeMs(amount: number | null | undefined): number {
  if (amount == null || !Number.isInteger(amount) || amount < 0) {
    return BUSY_NOTICE_AFTER_MS;
  }
  return Math.min(amount, MAX_BUSY_NOTICE_SECONDS) * 1000;
}

/** Reads the delay from system settings; a missing row or a read error uses the default. */
export async function getBusyNoticeAfterMs(
  database: Pick<typeof db, "select">,
): Promise<number> {
  try {
    const [row] = await database
      .select({ amount: SettingsTable.amount })
      .from(SettingsTable)
      .where(
        eq(SettingsTable.code, SYSTEM_SETTING_CODE.AGENT_BUSY_NOTICE_SECONDS),
      )
      .limit(1);
    return busyNoticeMs(row?.amount);
  } catch (error) {
    console.error("[agent] busy notice setting unavailable", error);
    return BUSY_NOTICE_AFTER_MS;
  }
}
/** At most one busy notice per chat in this window, retries included. */
export const BUSY_NOTICE_COOLDOWN_SECONDS = 10 * 60;

/**
 * Claims the right to send a busy notice in this chat. Fails closed: when
 * Redis is down no notice is sent, since a missed notice costs less than two.
 */
export async function claimBusyNotice(
  conversationId: string,
): Promise<boolean> {
  try {
    const result = await redisClient.set(
      `agent:busy-notice:${conversationId}`,
      "1",
      { nx: true, ex: BUSY_NOTICE_COOLDOWN_SECONDS },
    );
    return result === "OK";
  } catch (error) {
    console.error("[agent] busy notice check unavailable", error);
    return false;
  }
}
