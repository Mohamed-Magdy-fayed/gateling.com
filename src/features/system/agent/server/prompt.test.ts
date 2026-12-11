import { describe, expect, test, vi } from "vitest";

vi.mock("@/env/server", () => ({ env: {} }));

import { buildSystemPrompt, SOUL } from "./prompt";

describe("the system prompt", () => {
  const prompt = buildSystemPrompt({
    now: new Date("2026-12-11T10:00:00Z"),
    timezone: "Africa/Cairo",
    channel: "web",
  });

  test("has the project discovery section and the brief action", () => {
    expect(SOUL).toContain("## Project discovery");
    expect(SOUL).not.toContain("## Discovery:");
    expect(prompt).toContain('"type": "brief"');
    expect(prompt).toContain("not_a_fit");
  });

  test("keeps the no-prices and no-budget rules", () => {
    expect(SOUL).toContain("never quote prices or timelines");
    expect(SOUL).toContain("Do NOT ask about budget");
    expect(prompt).not.toMatch(/budget in the brief[^.]*ask/i);
  });
});
