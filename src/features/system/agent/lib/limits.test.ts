import { beforeEach, describe, expect, test, vi } from "vitest";

/** An in-memory stand-in for the slice of Upstash Redis the limiter uses. */
const redis = vi.hoisted(() => {
  const store = new Map<string, number | string>();
  const ttl = new Map<string, number>();
  const flags = { fail: false };
  return {
    store,
    ttl,
    flags,
    client: {
      async incrby(key: string, by: number) {
        if (flags.fail) throw new Error("redis down");
        const next = Number(store.get(key) ?? 0) + by;
        store.set(key, next);
        return next;
      },
      async expire(key: string, seconds: number) {
        ttl.set(key, seconds);
        return 1;
      },
      async exists(...keys: string[]) {
        if (flags.fail) throw new Error("redis down");
        return keys.filter((key) => store.has(key)).length;
      },
      async set(
        key: string,
        value: string,
        options?: { ex?: number; nx?: boolean },
      ) {
        if (flags.fail) throw new Error("redis down");
        if (options?.nx && store.has(key)) return null;
        store.set(key, value);
        if (options?.ex) ttl.set(key, options.ex);
        return "OK";
      },
      async del(...keys: string[]) {
        for (const key of keys) store.delete(key);
        return keys.length;
      },
      async get(key: string) {
        return store.get(key) ?? null;
      },
    },
  };
});
vi.mock("@/integrations/redis", () => ({ redisClient: redis.client }));

import {
  addStrike,
  type AgentLimits,
  cairoDayKey,
  chargeExtraModelCalls,
  claimLimitNotice,
  DEFAULT_AGENT_LIMITS,
  getAgentLimits,
  getGlobalCallsToday,
  isMuted,
  MUTE_SECONDS,
  reserveModelCall,
  secondsUntilCairoMidnight,
  unmuteSender,
} from "./limits";

const NOW = new Date("2026-12-10T12:00:00Z");
const limits: AgentLimits = {
  perSenderDaily: 3,
  globalDaily: 5,
  strikesBeforeMute: 3,
};

beforeEach(() => {
  redis.store.clear();
  redis.ttl.clear();
  redis.flags.fail = false;
});

describe("the Cairo day", () => {
  test("rolls over at Cairo midnight in winter (UTC+2)", () => {
    expect(cairoDayKey(new Date("2026-12-10T21:59:59Z"))).toBe("2026-12-10");
    expect(cairoDayKey(new Date("2026-12-10T22:00:00Z"))).toBe("2026-12-11");
  });

  test("rolls over at Cairo midnight in summer (UTC+3)", () => {
    expect(cairoDayKey(new Date("2026-07-10T20:59:59Z"))).toBe("2026-07-10");
    expect(cairoDayKey(new Date("2026-07-10T21:00:00Z"))).toBe("2026-07-11");
  });

  test("counts the seconds to the next Cairo midnight", () => {
    expect(secondsUntilCairoMidnight(new Date("2026-12-10T21:59:00Z"))).toBe(60);
    expect(secondsUntilCairoMidnight(new Date("2026-12-10T22:00:00Z"))).toBe(
      24 * 60 * 60,
    );
  });
});

describe("getAgentLimits", () => {
  const dbWith = (rows: Array<{ code: string; amount: number | null }>) =>
    ({
      select: () => ({ from: () => ({ where: async () => rows }) }),
    }) as unknown as Parameters<typeof getAgentLimits>[0];

  test("uses the defaults when no rows exist", async () => {
    expect(await getAgentLimits(dbWith([]))).toEqual({
      perSenderDaily: 40,
      globalDaily: 900,
      strikesBeforeMute: 3,
    });
    expect(DEFAULT_AGENT_LIMITS).toEqual({
      perSenderDaily: 40,
      globalDaily: 900,
      strikesBeforeMute: 3,
    });
  });

  test("reads the three settings and ignores invalid amounts", async () => {
    expect(
      await getAgentLimits(
        dbWith([
          { code: "00023", amount: 7 },
          { code: "00024", amount: 0 },
          { code: "00025", amount: null },
        ]),
      ),
    ).toEqual({ perSenderDaily: 7, globalDaily: 900, strikesBeforeMute: 3 });
  });
});

describe("daily model-call budget", () => {
  test("allows calls up to the per-sender cap, then refuses", async () => {
    for (let i = 1; i <= 3; i += 1) {
      expect(await reserveModelCall("wa:2011", limits, NOW)).toMatchObject({
        allowed: true,
        senderCalls: i,
      });
    }
    expect(await reserveModelCall("wa:2011", limits, NOW)).toEqual({
      allowed: false,
      reason: "sender_daily",
    });
  });

  test("a refused sender does not spend the global budget", async () => {
    for (let i = 0; i < 6; i += 1) await reserveModelCall("wa:2011", limits, NOW);
    expect(await getGlobalCallsToday(NOW)).toBe(3);
  });

  test("senders are counted separately", async () => {
    for (let i = 0; i < 3; i += 1) await reserveModelCall("a", limits, NOW);
    expect(await reserveModelCall("b", limits, NOW)).toMatchObject({
      allowed: true,
      senderCalls: 1,
    });
  });

  test("the global cap stops everyone", async () => {
    await reserveModelCall("a", limits, NOW);
    await reserveModelCall("a", limits, NOW);
    await reserveModelCall("b", limits, NOW);
    await reserveModelCall("b", limits, NOW);
    await reserveModelCall("c", limits, NOW);
    expect(await reserveModelCall("d", limits, NOW)).toEqual({
      allowed: false,
      reason: "global_daily",
    });
  });

  test("a new Cairo day starts fresh counters", async () => {
    for (let i = 0; i < 4; i += 1) await reserveModelCall("a", limits, NOW);
    const tomorrow = new Date("2026-12-10T22:30:00Z");
    expect(await reserveModelCall("a", limits, tomorrow)).toMatchObject({
      allowed: true,
      senderCalls: 1,
      globalCalls: 1,
    });
  });

  test("counters expire shortly after Cairo midnight", async () => {
    await reserveModelCall("a", limits, new Date("2026-12-10T21:00:00Z"));
    const ttls = [...redis.ttl.values()];
    expect(ttls.length).toBeGreaterThan(0);
    for (const seconds of ttls) {
      expect(seconds).toBe(3600 + 3600);
    }
  });

  test("extra calls count toward both counters without being refused", async () => {
    await reserveModelCall("a", limits, NOW);
    await chargeExtraModelCalls("a", 2, NOW);
    expect(await getGlobalCallsToday(NOW)).toBe(3);
    expect(await reserveModelCall("a", limits, NOW)).toEqual({
      allowed: false,
      reason: "sender_daily",
    });
  });

  test("keys never contain the raw sender id", async () => {
    await reserveModelCall("201123862218", limits, NOW);
    expect([...redis.store.keys()].join(" ")).not.toContain("201123862218");
  });

  test("fails open when Redis is down", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    redis.flags.fail = true;
    expect(await reserveModelCall("a", limits, NOW)).toMatchObject({
      allowed: true,
    });
  });
});

describe("junk strikes and mute", () => {
  test("mutes after the third strike, for 24 hours", async () => {
    expect(await addStrike("a", limits)).toEqual({ strikes: 1, muted: false });
    expect(await addStrike("a", limits)).toEqual({ strikes: 2, muted: false });
    expect(await isMuted("a")).toBe(false);
    expect(await addStrike("a", limits)).toEqual({ strikes: 3, muted: true });
    expect(await isMuted("a")).toBe(true);
    const muteTtl = [...redis.ttl.entries()].find(([key]) =>
      key.startsWith("agent:mute:"),
    );
    expect(muteTtl?.[1]).toBe(MUTE_SECONDS);
  });

  test("a muted sender gets no model call and is not charged", async () => {
    for (let i = 0; i < 3; i += 1) await addStrike("a", limits);
    expect(await reserveModelCall("a", limits, NOW)).toEqual({
      allowed: false,
      reason: "muted",
    });
    expect(await getGlobalCallsToday(NOW)).toBe(0);
  });

  test("strikes are per sender", async () => {
    for (let i = 0; i < 3; i += 1) await addStrike("a", limits);
    expect(await isMuted("b")).toBe(false);
    expect(await addStrike("b", limits)).toEqual({ strikes: 1, muted: false });
  });

  test("the strike threshold comes from the limits", async () => {
    const strict = { ...limits, strikesBeforeMute: 1 };
    expect(await addStrike("a", strict)).toEqual({ strikes: 1, muted: true });
  });

  test("unmute lifts the mute and forgets the strikes", async () => {
    for (let i = 0; i < 3; i += 1) await addStrike("a", limits);
    await unmuteSender("a");
    expect(await isMuted("a")).toBe(false);
    expect(await addStrike("a", limits)).toEqual({ strikes: 1, muted: false });
  });

  test("a muted sender stays muted for the whole window, then strikes restart", async () => {
    for (let i = 0; i < 3; i += 1) await addStrike("a", limits);
    // After the mute key expires (simulated), the old strikes are gone too.
    redis.store.delete([...redis.store.keys()].find((k) => k.includes("mute"))!);
    expect(await isMuted("a")).toBe(false);
    expect(await addStrike("a", limits)).toEqual({ strikes: 1, muted: false });
  });

  test("fails open when Redis is down", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    redis.flags.fail = true;
    expect(await addStrike("a", limits)).toEqual({ strikes: 0, muted: false });
    expect(await isMuted("a")).toBe(false);
  });
});

describe("the once-a-day limit notice", () => {
  test("is claimed once per sender per Cairo day", async () => {
    expect(await claimLimitNotice("a", NOW)).toBe(true);
    expect(await claimLimitNotice("a", NOW)).toBe(false);
    expect(await claimLimitNotice("b", NOW)).toBe(true);
    const nextDay = new Date("2026-12-11T12:00:00Z");
    expect(await claimLimitNotice("a", nextDay)).toBe(true);
  });

  test("fails open when Redis is down", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    redis.flags.fail = true;
    expect(await claimLimitNotice("a", NOW)).toBe(true);
  });
});
