import { describe, expect, test, vi } from "vitest";

import { screenMessage } from "../lib/filter";
import { WELCOME } from "../lib/replies";
import {
  type IntakeDeps,
  type IntakeMessage,
  routeCustomerMessage,
} from "./intake";

const NOW = new Date("2026-12-10T12:00:00Z");
const LIMITS = { perSenderDaily: 20, globalDaily: 900, strikesBeforeMute: 3 };

function message(text: string, over: Partial<IntakeMessage> = {}) {
  return {
    conversationId: "conv-1",
    messageId: "msg-1",
    channel: "web" as const,
    senderId: "visitor-1",
    text,
    recent: [],
    now: NOW,
    ...over,
  };
}

function setup(over: Partial<IntakeDeps> = {}) {
  const deps = {
    screen: screenMessage,
    getLimits: vi.fn(async () => LIMITS),
    addStrike: vi.fn(async () => ({ strikes: 1, muted: false })),
    isMuted: vi.fn(async () => false),
    markScreen: vi.fn(async () => undefined),
    storeReply: vi.fn(async () => undefined),
    enqueueAgent: vi.fn(async () => undefined),
    ...over,
  } satisfies IntakeDeps;
  return deps;
}

describe("routeCustomerMessage", () => {
  test("a first greeting gets the fixed welcome and no model call", async () => {
    const deps = setup();
    const outcome = await routeCustomerMessage(message("hi"), deps);
    expect(outcome).toEqual({ kind: "welcome" });
    expect(deps.storeReply).toHaveBeenCalledWith("conv-1", WELCOME.en, "web");
    expect(deps.enqueueAgent).not.toHaveBeenCalled();
    expect(deps.markScreen).not.toHaveBeenCalled();
  });

  test("an Arabic greeting gets the Arabic welcome", async () => {
    const deps = setup();
    await routeCustomerMessage(message("مرحبا"), deps);
    expect(deps.storeReply).toHaveBeenCalledWith("conv-1", WELCOME.ar, "web");
  });

  test("a repeated greeting is dropped with its reason and nothing is stored or queued", async () => {
    const deps = setup();
    const outcome = await routeCustomerMessage(
      message("hi", {
        recent: [
          { text: "hi", at: new Date(NOW.getTime() - 60_000), fromCustomer: true },
          { text: WELCOME.en, at: new Date(NOW.getTime() - 59_000), fromCustomer: false },
        ],
      }),
      deps,
    );
    expect(outcome.kind).toBe("drop");
    expect(deps.markScreen).toHaveBeenCalledWith("msg-1", expect.any(String));
    expect(deps.storeReply).not.toHaveBeenCalled();
    expect(deps.enqueueAgent).not.toHaveBeenCalled();
    expect(deps.addStrike).not.toHaveBeenCalled();
  });

  test("abuse is a strike: marked, struck, never queued", async () => {
    const deps = setup({
      addStrike: vi.fn(async () => ({ strikes: 3, muted: true })),
    });
    const outcome = await routeCustomerMessage(
      message("whatever", { text: "whatever" }),
      { ...deps, screen: () => ({ kind: "strike", reason: "abuse" }) },
    );
    expect(outcome).toEqual({ kind: "strike", reason: "abuse", muted: true });
    expect(deps.markScreen).toHaveBeenCalledWith("msg-1", "abuse");
    expect(deps.addStrike).toHaveBeenCalledWith("visitor-1", LIMITS);
    expect(deps.enqueueAgent).not.toHaveBeenCalled();
  });

  test("gibberish from the real filter is a strike", async () => {
    const deps = setup();
    const outcome = await routeCustomerMessage(message("!!@@##$$%%^^&&**"), deps);
    expect(outcome.kind).toBe("strike");
    expect(deps.addStrike).toHaveBeenCalledOnce();
  });

  test("a real question passes and wakes the agent", async () => {
    const deps = setup();
    const outcome = await routeCustomerMessage(
      message("How much does a booking website cost?"),
      deps,
    );
    expect(outcome).toEqual({ kind: "queued" });
    expect(deps.enqueueAgent).toHaveBeenCalledWith("conv-1");
    expect(deps.markScreen).not.toHaveBeenCalled();
  });

  test("a passing message from a muted sender is marked muted and not queued", async () => {
    const deps = setup({ isMuted: vi.fn(async () => true) });
    const outcome = await routeCustomerMessage(
      message("How much does a booking website cost?"),
      deps,
    );
    expect(outcome).toEqual({ kind: "muted" });
    expect(deps.isMuted).toHaveBeenCalledWith("visitor-1");
    expect(deps.markScreen).toHaveBeenCalledWith("msg-1", "muted");
    expect(deps.enqueueAgent).not.toHaveBeenCalled();
  });

  test("the welcome is stored on the message's own channel", async () => {
    const deps = setup();
    await routeCustomerMessage(message("hello", { channel: "whatsapp" }), deps);
    expect(deps.storeReply).toHaveBeenCalledWith("conv-1", WELCOME.en, "whatsapp");
  });
});
