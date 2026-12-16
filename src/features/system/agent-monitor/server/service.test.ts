import { describe, expect, it } from "vitest";

import { limitUsedPercent, recentFirst } from "../lib/snapshot";
import { getTowerSnapshot } from "./service";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const request = (seq: number, extra: Record<string, unknown> = {}) => ({
  id: `r${seq}`,
  seq,
  started_at: "2026-12-16T13:00:00+02:00",
  status: "done",
  ms: 1200,
  layers: [{ layer: "access", ok: true }],
  ...extra,
});

const snapshot = {
  live: [{ ...request(9), status: "running", now: "agent step 1" }],
  done: [request(1), request(3), request(2)],
  stats: {
    requests_today: 3,
    model_calls_today: 250,
    free_daily_limit: 1000,
    cache_hits_today: 1,
    blocked_today: 0,
    evals_failed_today: 0,
    avg_ms_today: 1200,
  },
  server_time: "2026-12-16T13:00:05+02:00",
};

describe("getTowerSnapshot", () => {
  it("is not configured without the tower URL or admin key", async () => {
    expect(await getTowerSnapshot({ url: undefined, adminKey: "k" })).toEqual({
      state: "not_configured",
    });
    expect(
      await getTowerSnapshot({
        url: "https://tower.test",
        adminKey: undefined,
      }),
    ).toEqual({ state: "not_configured" });
  });

  it("asks /monitor/api with the admin key and returns newest first", async () => {
    let seenUrl = "";
    let seenAuth = "";
    const result = await getTowerSnapshot({
      url: "https://tower.test/",
      adminKey: "admin-key",
      fetchImpl: async (input, init) => {
        seenUrl = String(input);
        seenAuth = new Headers(init?.headers).get("Authorization") ?? "";
        return jsonResponse(snapshot);
      },
    });
    expect(seenUrl).toBe("https://tower.test/monitor/api");
    expect(seenAuth).toBe("Bearer admin-key");
    expect(result.state).toBe("ok");
    if (result.state !== "ok") return;
    expect(result.snapshot.done.map((r) => r.seq)).toEqual([3, 2, 1]);
    expect(result.snapshot.live[0]?.now).toBe("agent step 1");
  });

  it("reports a wrong admin key as forbidden", async () => {
    const result = await getTowerSnapshot({
      url: "https://tower.test",
      adminKey: "wrong",
      fetchImpl: async () => jsonResponse({ error: "admin key needed" }, 403),
    });
    expect(result).toEqual({ state: "offline", reason: "forbidden" });
  });

  it("reports a PC that cannot be reached as unreachable", async () => {
    const result = await getTowerSnapshot({
      url: "https://tower.test",
      adminKey: "k",
      fetchImpl: async () => {
        throw new TypeError("fetch failed");
      },
    });
    expect(result).toEqual({ state: "offline", reason: "unreachable" });
  });

  it("reports a slow tower as a timeout", async () => {
    const result = await getTowerSnapshot({
      url: "https://tower.test",
      adminKey: "k",
      timeoutMs: 10,
      fetchImpl: (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const error = new Error("aborted");
            error.name = "AbortError";
            reject(error);
          });
        }),
    });
    expect(result).toEqual({ state: "offline", reason: "timeout" });
  });

  it("reports a body that is not the monitor's as a bad response", async () => {
    const result = await getTowerSnapshot({
      url: "https://tower.test",
      adminKey: "k",
      fetchImpl: async () => jsonResponse({ hello: "world" }),
    });
    expect(result).toEqual({ state: "offline", reason: "bad_response" });
  });
});

describe("snapshot helpers", () => {
  it("caps the recent list", () => {
    const many = Array.from({ length: 80 }, (_, i) => ({
      ...request(i),
      now: null,
    }));
    // biome-ignore lint/suspicious/noExplicitAny: test data matches the parsed shape
    const recent = recentFirst(many as any, 50);
    expect(recent).toHaveLength(50);
    expect(recent[0]?.seq).toBe(79);
  });

  it("works out the share of the free daily limit", () => {
    expect(limitUsedPercent(snapshot.stats)).toBe(25);
    expect(
      limitUsedPercent({ ...snapshot.stats, model_calls_today: 5000 }),
    ).toBe(100);
    expect(limitUsedPercent({ ...snapshot.stats, free_daily_limit: 0 })).toBe(
      0,
    );
  });
});
