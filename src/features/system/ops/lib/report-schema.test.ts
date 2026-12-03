import { describe, expect, it } from "vitest";

import { reportSchema } from "./report-schema";

const minimal = { source: { slug: "hermes-pc" } };

describe("reportSchema", () => {
  it("accepts a bare heartbeat and fills defaults", () => {
    const parsed = reportSchema.parse(minimal);
    expect(parsed.services).toEqual([]);
    expect(parsed.metrics).toEqual({});
    expect(parsed.events).toEqual([]);
  });

  it("accepts a full Hermes-style report", () => {
    const parsed = reportSchema.parse({
      ...minimal,
      reportedAt: "2026-12-03T10:00:00+02:00",
      services: [
        {
          key: "gateway",
          name: "WhatsApp gateway",
          kind: "gateway",
          status: "up",
          lastRunAt: "2026-12-03T10:00:00Z",
          lastRunOk: true,
          intervalSeconds: 180,
          meta: { port: 8787 },
        },
      ],
      metrics: { chatsToday: 4, alertsFailed: 0 },
      templates: [{ name: "lead_alert", status: "PENDING" }],
      events: [{ level: "warn", message: "ngrok restarted" }],
    });
    expect(parsed.services[0]?.status).toBe("up");
  });

  it.each([
    ["a bad source slug", { source: { slug: "Hermes PC" } }],
    [
      "an unknown status",
      { ...minimal, services: [{ key: "a", name: "A", status: "ok" }] },
    ],
    ["a non-numeric metric", { ...minimal, metrics: { chats: "4" } }],
    [
      "a metric name with spaces",
      { ...minimal, metrics: { "chats today": 4 } },
    ],
    [
      "an oversized detail",
      {
        ...minimal,
        services: [
          { key: "a", name: "A", status: "up", detail: "x".repeat(301) },
        ],
      },
    ],
    [
      "too many services",
      {
        ...minimal,
        services: Array.from({ length: 51 }, (_, i) => ({
          key: `s${i}`,
          name: "S",
          status: "up",
        })),
      },
    ],
    [
      "a token in a detail",
      {
        ...minimal,
        services: [
          {
            key: "a",
            name: "A",
            status: "up",
            detail: "key gl_live_abcdefghijklmnop",
          },
        ],
      },
    ],
    [
      "a phone number in an event",
      {
        ...minimal,
        events: [{ level: "info", message: "lead +20 112 386 2218 chatted" }],
      },
    ],
    ["a non-date timestamp", { ...minimal, reportedAt: "yesterday" }],
  ])("rejects %s", (_label, body) => {
    expect(reportSchema.safeParse(body).success).toBe(false);
  });
});
