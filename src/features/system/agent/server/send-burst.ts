import "server-only";

import { createHash } from "node:crypto";

import { rateLimitSubject } from "@/features/core/bot-guard/lib/rules";
import { redisClient } from "@/integrations/redis";

/** Burst caps on the site chat's send, per visitor and per network address. */
export const SEND_BURST_WINDOW_SECONDS = 60;
export const SEND_BURST_PER_VISITOR = 8;
export const SEND_BURST_PER_IP = 20;

async function overLimit(key: string, limit: number): Promise<boolean> {
  // The expiry is set together with the key (see bot-guard's limiter): a
  // separate INCR then EXPIRE can leave a key that never expires.
  const tx = redisClient.multi();
  tx.set(key, 0, { ex: SEND_BURST_WINDOW_SECONDS, nx: true });
  tx.incr(key);
  const [, count] = await tx.exec<[unknown, number]>();
  return count > limit;
}

/**
 * True when this visitor or this address has sent too many chat messages in
 * the last minute. Fails open when Redis is down, like the rest of the
 * limiters: the junk filter and the daily model budget still apply.
 */
export async function isSendBurstExceeded(
  visitorKey: string,
  ip: string,
): Promise<boolean> {
  const visitorHash = createHash("sha256")
    .update(visitorKey)
    .digest("hex")
    .slice(0, 16);
  try {
    const [visitor, address] = await Promise.all([
      overLimit(`ratelimit:chat:visitor:${visitorHash}`, SEND_BURST_PER_VISITOR),
      ip === "unknown"
        ? false
        : overLimit(
            `ratelimit:chat:ip:${rateLimitSubject(ip)}`,
            SEND_BURST_PER_IP,
          ),
    ]);
    return visitor || address;
  } catch (error) {
    console.error("[agent] send burst limit unavailable", error);
    return false;
  }
}
