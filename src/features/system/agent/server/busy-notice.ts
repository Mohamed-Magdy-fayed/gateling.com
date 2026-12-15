import "server-only";

import { redisClient } from "@/integrations/redis";

/**
 * A model turn still running after this long gets the busy notice. The
 * customer has already waited out the 10 s debounce, and a healthy free model
 * answers in about 3-5 s, so 6 s means the model is slow or a fallback runs.
 */
export const BUSY_NOTICE_AFTER_MS = 6_000;
/** At most one busy notice per chat in this window, retries included. */
export const BUSY_NOTICE_COOLDOWN_SECONDS = 10 * 60;

/**
 * Claims the right to send a busy notice in this chat. Fails closed: when
 * Redis is down no notice is sent, since a missed notice costs less than two.
 */
export async function claimBusyNotice(conversationId: string): Promise<boolean> {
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
