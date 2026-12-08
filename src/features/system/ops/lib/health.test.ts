import { describe, expect, it } from "vitest";

import { overallState, serviceState, sourceFreshness } from "./health";

const now = new Date("2026-12-03T12:00:00Z");
const ago = (seconds: number) => new Date(now.getTime() - seconds * 1000);

describe("sourceFreshness", () => {
  it("is never before the first report", () => {
    expect(sourceFreshness(null, 300, now)).toBe("never");
  });
  it("is fresh inside the window and stale past it", () => {
    expect(sourceFreshness(ago(299), 300, now)).toBe("fresh");
    expect(sourceFreshness(ago(301), 300, now)).toBe("stale");
  });
});

describe("serviceState", () => {
  const up = { status: "up", lastRunAt: null, intervalSeconds: null } as const;

  it("reports unknown, not up, when the source went silent", () => {
    expect(serviceState(up, "stale", now)).toBe("unknown");
    expect(serviceState(up, "never", now)).toBe("unknown");
  });
  it("passes the reported status through when fresh", () => {
    expect(serviceState(up, "fresh", now)).toBe("up");
    expect(serviceState({ ...up, status: "down" }, "fresh", now)).toBe("down");
    expect(serviceState({ ...up, status: "degraded" }, "fresh", now)).toBe(
      "degraded",
    );
  });
  it("marks a job late once two intervals plus grace have passed", () => {
    const job = { status: "up", intervalSeconds: 180 } as const;
    expect(serviceState({ ...job, lastRunAt: ago(400) }, "fresh", now)).toBe(
      "up",
    );
    expect(serviceState({ ...job, lastRunAt: ago(430) }, "fresh", now)).toBe(
      "late",
    );
  });
  it("never calls a down job late", () => {
    const job = {
      status: "down",
      intervalSeconds: 60,
      lastRunAt: ago(9999),
    } as const;
    expect(serviceState(job, "fresh", now)).toBe("down");
  });
});

describe("overallState", () => {
  it("ranks empty, stale, critical, attention, ok", () => {
    expect(overallState("never", [])).toBe("empty");
    expect(overallState("stale", ["up"])).toBe("stale");
    expect(overallState("fresh", ["up", "down", "late"])).toBe("critical");
    expect(overallState("fresh", ["up", "late"])).toBe("attention");
    expect(overallState("fresh", ["up", "degraded"])).toBe("attention");
    expect(overallState("fresh", ["up", "up"])).toBe("ok");
    expect(overallState("fresh", [])).toBe("ok");
  });
});
