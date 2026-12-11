import "server-only";

import { createHash } from "node:crypto";

import { redisClient } from "@/integrations/redis";

/** Write attempts (book or request) per phone per window. */
export const BOT_WRITES_PER_PHONE = 6;
const WINDOW_SECONDS = 60 * 60;

/** The key never holds the phone itself, only a short hash of its tail. */
export function botPhoneBucket(tail: string): string {
  const digest = createHash("sha256").update(tail).digest("hex").slice(0, 16);
  return `ratelimit:booking-bot-phone:${digest}`;
}

/**
 * Charges one write attempt against this phone and says whether it is now over
 * budget. The per-key limit already bounds the bot overall; this stops one
 * number (a looping chat, or a hostile client) from hammering the write tools.
 * Fixed window, and fails open if Redis is down, like the API-key limiter.
 */
export async function overPhoneBudget(tail: string): Promise<boolean> {
  const bucket = botPhoneBucket(tail);
  try {
    const count = await redisClient.incr(bucket);
    if (count === 1) await redisClient.expire(bucket, WINDOW_SECONDS);
    return count > BOT_WRITES_PER_PHONE;
  } catch (error) {
    console.error("[booking-bot] phone rate limit unavailable", error);
    return false;
  }
}
