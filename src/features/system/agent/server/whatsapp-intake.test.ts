import { describe, expect, test, vi } from "vitest";

import { screenMessage } from "../lib/filter";
import { WELCOME } from "../lib/replies";
import {
  intakeWhatsAppMessage,
  type StoredWhatsAppMessage,
  type WhatsAppIntakeDeps,
} from "./whatsapp-intake";

const NOW = new Date("2026-12-11T12:00:00Z");
const LIMITS = { perSenderDaily: 40, globalDaily: 900, strikesBeforeMute: 3 };

function stored(
  over: Partial<StoredWhatsAppMessage> = {},
): StoredWhatsAppMessage {
  return {
    id: "msg-1",
    conversationId: "conv-1",
    body: "I need a booking system for my clinic",
    createdAt: NOW,
    channel: "whatsapp",
    waId: "201000000001",
    owner: "ai",
    ...over,
  };
}

function setup(
  message: StoredWhatsAppMessage | null,
  over: Partial<WhatsAppIntakeDeps> = {},
) {
  return {
    screen: screenMessage,
    getLimits: vi.fn(async () => LIMITS),
    addStrike: vi.fn(async () => ({ strikes: 1, muted: false })),
    isMuted: vi.fn(async () => false),
    markScreen: vi.fn(async () => undefined),
    storeReply: vi.fn(async () => undefined),
    enqueueAgent: vi.fn(async () => undefined),
    loadMessage: vi.fn(async () => message),
    loadRecent: vi.fn(async () => []),
    isBurst: vi.fn(async () => false),
    now: () => NOW,
    ...over,
  } satisfies WhatsAppIntakeDeps;
}

describe("intakeWhatsAppMessage", () => {
  test("a real customer question wakes the agent for that conversation", async () => {
    const deps = setup(stored());
    const result = await intakeWhatsAppMessage("msg-1", deps);
    expect(result).toEqual({ outcome: "queued" });
    expect(deps.enqueueAgent).toHaveBeenCalledWith("conv-1");
    // Limits are per sender: the wa_id is the sender id.
    expect(deps.isMuted).toHaveBeenCalledWith("201000000001");
    expect(deps.isBurst).toHaveBeenCalledWith("201000000001");
  });

  test("a first greeting gets the fixed welcome on WhatsApp, no model", async () => {
    const deps = setup(stored({ body: "hi" }));
    const result = await intakeWhatsAppMessage("msg-1", deps);
    expect(result).toEqual({ outcome: "welcome" });
    expect(deps.storeReply).toHaveBeenCalledWith(
      "conv-1",
      WELCOME.en,
      "whatsapp",
    );
    expect(deps.enqueueAgent).not.toHaveBeenCalled();
  });

  test("a human takeover stops everything: no welcome, no screening, no agent", async () => {
    const deps = setup(stored({ body: "hi", owner: "human" }));
    const result = await intakeWhatsAppMessage("msg-1", deps);
    expect(result).toEqual({ outcome: "human_owned" });
    expect(deps.storeReply).not.toHaveBeenCalled();
    expect(deps.enqueueAgent).not.toHaveBeenCalled();
    expect(deps.markScreen).not.toHaveBeenCalled();
    expect(deps.isBurst).not.toHaveBeenCalled();
  });

  test("a burst from one sender is marked and never reaches the agent", async () => {
    const deps = setup(stored(), { isBurst: vi.fn(async () => true) });
    const result = await intakeWhatsAppMessage("msg-1", deps);
    expect(result).toEqual({ outcome: "burst" });
    expect(deps.markScreen).toHaveBeenCalledWith("msg-1", "burst");
    expect(deps.enqueueAgent).not.toHaveBeenCalled();
  });

  test("a muted sender is marked muted", async () => {
    const deps = setup(stored(), { isMuted: vi.fn(async () => true) });
    const result = await intakeWhatsAppMessage("msg-1", deps);
    expect(result).toEqual({ outcome: "muted" });
    expect(deps.markScreen).toHaveBeenCalledWith("msg-1", "muted");
    expect(deps.enqueueAgent).not.toHaveBeenCalled();
  });

  test("the filter compares against the thread's earlier messages", async () => {
    const earlier = [
      { text: "hi", at: new Date(NOW.getTime() - 60_000), fromCustomer: true },
      {
        text: WELCOME.en,
        at: new Date(NOW.getTime() - 59_000),
        fromCustomer: false,
      },
    ];
    const deps = setup(stored({ body: "hi" }), {
      loadRecent: vi.fn(async () => earlier),
    });
    const result = await intakeWhatsAppMessage("msg-1", deps);
    expect(result.outcome).toBe("drop");
    expect(deps.storeReply).not.toHaveBeenCalled();
  });

  test("a missing message or a web thread is skipped", async () => {
    expect(await intakeWhatsAppMessage("msg-1", setup(null))).toEqual({
      outcome: "missing",
    });
    expect(
      await intakeWhatsAppMessage(
        "msg-1",
        setup(stored({ channel: "web", waId: null })),
      ),
    ).toEqual({ outcome: "not_whatsapp" });
  });
});
