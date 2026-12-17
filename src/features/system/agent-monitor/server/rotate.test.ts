import { createHash } from "node:crypto";

import { describe, expect, test, vi } from "vitest";

import {
  generateTowerKey,
  ROTATION_GRACE_SECONDS,
  rotateTowerKeys,
} from "./rotate";

const config = {
  url: "https://tower.example",
  siteKey: "old-site",
  adminKey: "old-admin",
};
const sha = (v: string) => createHash("sha256").update(v).digest("hex");

function deps(
  over: { status?: number; throws?: Error; saveFails?: boolean } = {},
) {
  const keys = ["new-site", "new-admin"];
  const fetchImpl = vi.fn(
    async (_url: string | URL | Request, _init?: RequestInit) => {
      if (over.throws) throw over.throws;
      return new Response("{}", { status: over.status ?? 200 });
    },
  );
  const save = vi.fn(async () => {
    if (over.saveFails) throw new Error("db down");
  });
  return {
    config,
    fetchImpl,
    save,
    newKey: () => keys.shift() ?? "x",
    now: () => new Date("2026-12-16T12:00:00Z"),
  };
}

describe("rotateTowerKeys", () => {
  test("sends only hashes with the old admin key, then saves the new keys", async () => {
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    const d = deps();
    expect(await rotateTowerKeys(d)).toEqual({
      state: "rotated",
      rotatedAt: "2026-12-16T12:00:00.000Z",
    });
    const [url, init] = d.fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe("https://tower.example/v1/tower/keys");
    expect((init?.headers as Record<string, string>).Authorization).toBe(
      "Bearer old-admin",
    );
    const body = String(init?.body);
    expect(JSON.parse(body)).toEqual({
      site_sha256: sha("new-site"),
      admin_sha256: sha("new-admin"),
      grace_seconds: ROTATION_GRACE_SECONDS,
    });
    expect(body).not.toContain("new-site");
    expect(d.save).toHaveBeenCalledWith({
      siteKey: "new-site",
      adminKey: "new-admin",
    });
  });

  test("nothing to do without an address or admin key", async () => {
    expect(await rotateTowerKeys({ ...deps(), config: null })).toEqual({
      state: "not_configured",
    });
    expect(
      await rotateTowerKeys({
        ...deps(),
        config: { ...config, adminKey: null },
      }),
    ).toEqual({ state: "not_configured" });
  });

  test("keeps the old keys when the tower refuses or can't be reached", async () => {
    for (const [over, reason] of [
      [{ status: 403 }, "forbidden"],
      [{ status: 404 }, "rejected"],
      [{ throws: new Error("down") }, "unreachable"],
    ] as const) {
      const d = deps(over);
      expect(await rotateTowerKeys(d)).toEqual({ state: "failed", reason });
      expect(d.save).not.toHaveBeenCalled();
    }
  });

  test("reports a failed save so it can be retried in the grace period", async () => {
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    expect(await rotateTowerKeys(deps({ saveFails: true }))).toEqual({
      state: "failed",
      reason: "save_failed",
    });
    error.mockRestore();
  });

  test("generated keys are long and different", () => {
    const a = generateTowerKey();
    expect(a.length).toBeGreaterThanOrEqual(43);
    expect(a).not.toBe(generateTowerKey());
  });
});
