import "server-only";

import { createHash } from "node:crypto";

import { TZDate } from "@date-fns/tz";
import { addDays, differenceInSeconds, startOfDay } from "date-fns";
import { inArray } from "drizzle-orm";

import type { db } from "@/drizzle";
import { SettingsTable } from "@/drizzle/schema";
import {
  DEFAULT_AGENT_CALLS_GLOBAL_DAILY,
  DEFAULT_AGENT_CALLS_PER_SENDER_DAILY,
  DEFAULT_AGENT_STRIKES_BEFORE_MUTE,
  DEFAULT_BUSINESS_TIMEZONE,
  SYSTEM_SETTING_CODE,
} from "@/features/system/settings/lib/system-settings-registry";
import { redisClient } from "@/integrations/redis";

/**
 * Spend and abuse limits of the customer agent, kept in Redis.
 *
 * - Daily model calls per sender and across everyone. The day is the
 *   Africa/Cairo calendar day (the free OpenRouter quota is the thing being
 *   protected, and the owner thinks in Cairo days).
 * - Junk strikes: `strikesBeforeMute` strikes inside 24 hours mute the sender
 *   for 24 hours.
 *
 * Keys never hold the sender id itself, only a short hash of it (a sender is
 * a phone number or a visitor cookie id). Every function fails open when
 * Redis is down, like the booking bot's limiter: a dead cache must not take
 * the chat offline, and the model provider enforces its own hard quota.
 */

export const LIMITS_TIMEZONE = DEFAULT_BUSINESS_TIMEZONE;
export const MUTE_SECONDS = 24 * 60 * 60;
const STRIKE_WINDOW_SECONDS = 24 * 60 * 60;
/** Counters outlive their Cairo day a little so clock skew cannot reopen it. */
const COUNTER_GRACE_SECONDS = 60 * 60;

export type AgentLimits = {
  perSenderDaily: number;
  globalDaily: number;
  strikesBeforeMute: number;
};

export const DEFAULT_AGENT_LIMITS: AgentLimits = {
  perSenderDaily: DEFAULT_AGENT_CALLS_PER_SENDER_DAILY,
  globalDaily: DEFAULT_AGENT_CALLS_GLOBAL_DAILY,
  strikesBeforeMute: DEFAULT_AGENT_STRIKES_BEFORE_MUTE,
};

/** A positive whole-number setting, or the default when missing or invalid. */
function positiveAmount(amount: number | null | undefined, fallback: number) {
  return amount != null && Number.isInteger(amount) && amount > 0
    ? amount
    : fallback;
}

/** Reads the three limits from system settings; missing rows use the defaults. */
export async function getAgentLimits(
  database: Pick<typeof db, "select">,
): Promise<AgentLimits> {
  const rows = await database
    .select({ code: SettingsTable.code, amount: SettingsTable.amount })
    .from(SettingsTable)
    .where(
      inArray(SettingsTable.code, [
        SYSTEM_SETTING_CODE.AGENT_CALLS_PER_SENDER_DAILY,
        SYSTEM_SETTING_CODE.AGENT_CALLS_GLOBAL_DAILY,
        SYSTEM_SETTING_CODE.AGENT_STRIKES_BEFORE_MUTE,
      ]),
    );
  const amount = (code: string) =>
    rows.find((row) => row.code === code)?.amount;
  return {
    perSenderDaily: positiveAmount(
      amount(SYSTEM_SETTING_CODE.AGENT_CALLS_PER_SENDER_DAILY),
      DEFAULT_AGENT_LIMITS.perSenderDaily,
    ),
    globalDaily: positiveAmount(
      amount(SYSTEM_SETTING_CODE.AGENT_CALLS_GLOBAL_DAILY),
      DEFAULT_AGENT_LIMITS.globalDaily,
    ),
    strikesBeforeMute: positiveAmount(
      amount(SYSTEM_SETTING_CODE.AGENT_STRIKES_BEFORE_MUTE),
      DEFAULT_AGENT_LIMITS.strikesBeforeMute,
    ),
  };
}


/** `YYYY-MM-DD` of `now` on the Cairo calendar. */
export function cairoDayKey(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: LIMITS_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** Seconds from `now` to the next Cairo midnight (DST-safe), at least 1. */
export function secondsUntilCairoMidnight(now: Date): number {
  const local = new TZDate(now.getTime(), LIMITS_TIMEZONE);
  const nextMidnight = startOfDay(addDays(local, 1));
  return Math.max(1, differenceInSeconds(nextMidnight, local));
}

function senderHash(senderId: string): string {
  return createHash("sha256").update(senderId).digest("hex").slice(0, 16);
}

const senderDayKey = (senderId: string, now: Date) =>
  `agent:calls:${cairoDayKey(now)}:${senderHash(senderId)}`;
const globalDayKey = (now: Date) => `agent:calls:${cairoDayKey(now)}:all`;
const strikesKey = (senderId: string) =>
  `agent:strikes:${senderHash(senderId)}`;
const muteKey = (senderId: string) => `agent:mute:${senderHash(senderId)}`;

async function incrementWithExpiry(
  key: string,
  ttlSeconds: number,
  by = 1,
): Promise<number> {
  const count = await redisClient.incrby(key, by);
  if (count === by) await redisClient.expire(key, ttlSeconds);
  return count;
}

export type ModelCallDecision =
  | { allowed: true; senderCalls: number; globalCalls: number }
  | { allowed: false; reason: "muted" | "sender_daily" | "global_daily" };

/**
 * Charges one model call to the sender and to the global budget, or says why
 * it may not run. Call it right before the model, once per turn; use
 * `chargeExtraModelCalls` for the repair retry or a second call.
 *
 * A refused call does not consume the global budget: the sender cap is
 * checked first, so one noisy sender cannot spend everyone's allowance.
 */
export async function reserveModelCall(
  senderId: string,
  limits: AgentLimits,
  now: Date = new Date(),
): Promise<ModelCallDecision> {
  try {
    if ((await redisClient.exists(muteKey(senderId))) > 0) {
      return { allowed: false, reason: "muted" };
    }
    const ttl = secondsUntilCairoMidnight(now) + COUNTER_GRACE_SECONDS;
    const senderCalls = await incrementWithExpiry(
      senderDayKey(senderId, now),
      ttl,
    );
    if (senderCalls > limits.perSenderDaily) {
      return { allowed: false, reason: "sender_daily" };
    }
    const globalCalls = await incrementWithExpiry(globalDayKey(now), ttl);
    if (globalCalls > limits.globalDaily) {
      return { allowed: false, reason: "global_daily" };
    }
    return { allowed: true, senderCalls, globalCalls };
  } catch (error) {
    console.error("[agent] limits unavailable, allowing the call", error);
    return { allowed: true, senderCalls: 0, globalCalls: 0 };
  }
}

/**
 * Adds model calls that already happened (a repair retry, a second phrasing
 * call) to both counters. Never refuses; the next `reserveModelCall` sees
 * the higher count.
 */
export async function chargeExtraModelCalls(
  senderId: string,
  count: number,
  now: Date = new Date(),
): Promise<void> {
  if (count <= 0) return;
  try {
    const ttl = secondsUntilCairoMidnight(now) + COUNTER_GRACE_SECONDS;
    await Promise.all([
      incrementWithExpiry(senderDayKey(senderId, now), ttl, count),
      incrementWithExpiry(globalDayKey(now), ttl, count),
    ]);
  } catch (error) {
    console.error("[agent] could not record extra model calls", error);
  }
}

export type StrikeResult = { strikes: number; muted: boolean };

/**
 * Records one junk message. Reaching `strikesBeforeMute` inside the 24-hour
 * strike window mutes the sender for 24 hours and clears their strikes.
 */
export async function addStrike(
  senderId: string,
  limits: AgentLimits,
): Promise<StrikeResult> {
  try {
    const strikes = await incrementWithExpiry(
      strikesKey(senderId),
      STRIKE_WINDOW_SECONDS,
    );
    if (strikes < limits.strikesBeforeMute) return { strikes, muted: false };
    await redisClient.set(muteKey(senderId), "1", { ex: MUTE_SECONDS });
    await redisClient.del(strikesKey(senderId));
    return { strikes, muted: true };
  } catch (error) {
    console.error("[agent] could not record a strike", error);
    return { strikes: 0, muted: false };
  }
}

export async function isMuted(senderId: string): Promise<boolean> {
  try {
    return (await redisClient.exists(muteKey(senderId))) > 0;
  } catch (error) {
    console.error("[agent] mute check unavailable", error);
    return false;
  }
}

/** Lifts a mute and forgets the sender's strikes (the admin "unmute" action). */
export async function unmuteSender(senderId: string): Promise<void> {
  await redisClient.del(muteKey(senderId), strikesKey(senderId));
}

/** Today's global model calls, for the admin budget counter. */
export async function getGlobalCallsToday(now: Date = new Date()) {
  try {
    return Number((await redisClient.get(globalDayKey(now))) ?? 0);
  } catch (error) {
    console.error("[agent] usage counter unavailable", error);
    return 0;
  }
}

const noticeKey = (senderId: string, now: Date) =>
  `agent:notice:${cairoDayKey(now)}:${senderHash(senderId)}`;

/**
 * True the first time it is called for a sender on a Cairo day, false after.
 * Gates the fixed "leave your details" reply, so a sender who keeps writing
 * past the budget is not answered every time. Fails open (true) when Redis
 * is down: a repeated notice is better than a customer who hears nothing.
 */
export async function claimLimitNotice(
  senderId: string,
  now: Date = new Date(),
): Promise<boolean> {
  try {
    const result = await redisClient.set(noticeKey(senderId, now), "1", {
      nx: true,
      ex: secondsUntilCairoMidnight(now) + COUNTER_GRACE_SECONDS,
    });
    return result === "OK";
  } catch (error) {
    console.error("[agent] limit notice check unavailable", error);
    return true;
  }
}
