import { describe, expect, test, vi } from "vitest";

import { BUSY, OVER_BUDGET } from "../lib/replies";
import {
  type AgentConversation,
  decideAgentTurn,
  performAgentTurn,
  type RespondDeps,
  senderIdOf,
} from "./respond";
import type { AgentTurnResult } from "./turn";

const NOW = new Date("2026-12-10T12:00:00Z");
const LIMITS = { perSenderDaily: 20, globalDaily: 900, strikesBeforeMute: 3 };

const web: AgentConversation = {
  id: "conv-1",
  channel: "web",
  owner: "ai",
  waId: null,
  userId: null,
  visitorId: "visitor-1",
  lastCustomerText: "How much is a website?",
};
const whatsapp: AgentConversation = {
  ...web,
  channel: "whatsapp",
  waId: "201001234567",
  visitorId: null,
};

const call = {
  purpose: "reply" as const,
  model: "m",
  attempts: 1,
  promptChars: 10,
  completionChars: 10,
};

function turnResult(over: Partial<AgentTurnResult> = {}): AgentTurnResult {
  return { reply: "Sure!", outcome: "answered", calls: [call], ...over };
}

function setup(
  conversation: AgentConversation | null,
  over: Partial<RespondDeps> = {},
) {
  return {
    loadConversation: vi.fn(async () => conversation),
    getLimits: vi.fn(async () => LIMITS),
    reserve: vi.fn(async () => ({
      allowed: true as const,
      senderCalls: 1,
      globalCalls: 1,
    })),
    claimNotice: vi.fn(async () => true),
    runTurn: vi.fn(async () => turnResult()),
    claimBusyNotice: vi.fn(async () => true),
    getBusyNoticeAfterMs: async () => 0,
    chargeExtra: vi.fn(async () => undefined),
    storeReply: vi.fn(async () => undefined),
    now: () => NOW,
    ...over,
  } satisfies RespondDeps;
}

describe("senderIdOf", () => {
  test("WhatsApp is the wa_id; web is the user id, else the visitor id", () => {
    expect(senderIdOf(whatsapp)).toBe("201001234567");
    expect(senderIdOf(web)).toBe("visitor-1");
    expect(senderIdOf({ ...web, userId: "user-1" })).toBe("user-1");
    expect(senderIdOf({ ...web, visitorId: null })).toBeNull();
  });
});

describe("decideAgentTurn", () => {
  test("skips a missing conversation", async () => {
    const deps = setup(null);
    expect(await decideAgentTurn("conv-1", deps)).toEqual({
      action: "skip",
      reason: "no_conversation",
    });
  });

  test("a human-owned chat is skipped before any budget is touched", async () => {
    const deps = setup({ ...web, owner: "human" });
    expect(await decideAgentTurn("conv-1", deps)).toEqual({
      action: "skip",
      reason: "human_owned",
    });
    expect(deps.reserve).not.toHaveBeenCalled();
  });

  test("reserves a call for the visitor and goes ahead", async () => {
    const deps = setup(web);
    expect(await decideAgentTurn("conv-1", deps)).toEqual({
      action: "turn",
      senderId: "visitor-1",
      channel: "web",
    });
    expect(deps.reserve).toHaveBeenCalledWith("visitor-1", LIMITS, NOW);
  });

  test("a WhatsApp thread reserves against the wa_id", async () => {
    const deps = setup(whatsapp);
    await decideAgentTurn("conv-1", deps);
    expect(deps.reserve).toHaveBeenCalledWith("201001234567", LIMITS, NOW);
  });

  test("a muted sender gets nothing", async () => {
    const deps = setup(web, {
      reserve: vi.fn(async () => ({
        allowed: false as const,
        reason: "muted" as const,
      })),
    });
    expect(await decideAgentTurn("conv-1", deps)).toEqual({
      action: "skip",
      reason: "muted",
    });
    expect(deps.claimNotice).not.toHaveBeenCalled();
  });

  test.each(["sender_daily", "global_daily"] as const)(
    "a refused %s budget sends the notice the first time that day",
    async (reason) => {
      const deps = setup(web, {
        reserve: vi.fn(async () => ({ allowed: false as const, reason })),
      });
      expect(await decideAgentTurn("conv-1", deps)).toEqual({
        action: "notice",
        senderId: "visitor-1",
        channel: "web",
      });
      expect(deps.claimNotice).toHaveBeenCalledWith("visitor-1", NOW);
    },
  );

  test("the notice is not repeated the same day", async () => {
    const deps = setup(web, {
      reserve: vi.fn(async () => ({
        allowed: false as const,
        reason: "sender_daily" as const,
      })),
      claimNotice: vi.fn(async () => false),
    });
    expect(await decideAgentTurn("conv-1", deps)).toEqual({
      action: "skip",
      reason: "notice_already_sent",
    });
  });
});

describe("performAgentTurn", () => {
  test("stores the agent's reply on the thread's channel", async () => {
    const deps = setup(web);
    const outcome = await performAgentTurn(
      "conv-1",
      { action: "turn", senderId: "visitor-1", channel: "web" },
      deps,
    );
    expect(deps.runTurn).toHaveBeenCalledWith({ conversationId: "conv-1" });
    expect(deps.storeReply).toHaveBeenCalledWith("conv-1", "Sure!", "web");
    expect(outcome).toEqual({ replied: true, kind: "turn", extraCalls: 0 });
    expect(deps.chargeExtra).toHaveBeenCalledWith("visitor-1", 0, NOW);
  });

  test("charges the calls beyond the one reserved", async () => {
    const deps = setup(whatsapp, {
      runTurn: vi.fn(async () => turnResult({ calls: [call, call, call] })),
    });
    const outcome = await performAgentTurn(
      "conv-1",
      { action: "turn", senderId: "201001234567", channel: "whatsapp" },
      deps,
    );
    expect(deps.chargeExtra).toHaveBeenCalledWith("201001234567", 2, NOW);
    expect(deps.storeReply).toHaveBeenCalledWith("conv-1", "Sure!", "whatsapp");
    expect(outcome).toMatchObject({ replied: true, extraCalls: 2 });
  });

  test("a null reply stores nothing", async () => {
    const deps = setup(web, {
      runTurn: vi.fn(async () =>
        turnResult({ reply: null, outcome: "no_reply" }),
      ),
    });
    const outcome = await performAgentTurn(
      "conv-1",
      { action: "turn", senderId: "visitor-1", channel: "web" },
      deps,
    );
    expect(deps.storeReply).not.toHaveBeenCalled();
    expect(outcome).toEqual({ replied: false, reason: "no_reply" });
  });

  test("the budget notice is fixed text in the customer's language, with no model call", async () => {
    const deps = setup({ ...web, lastCustomerText: "عايز موقع" });
    const outcome = await performAgentTurn(
      "conv-1",
      { action: "notice", senderId: "visitor-1", channel: "web" },
      deps,
    );
    expect(deps.runTurn).not.toHaveBeenCalled();
    expect(deps.storeReply).toHaveBeenCalledWith(
      "conv-1",
      OVER_BUDGET.ar,
      "web",
    );
    expect(outcome).toMatchObject({ replied: true, kind: "notice" });
  });

  test("a takeover after the decision stops the model call and the reply", async () => {
    const deps = setup({ ...web, owner: "human" });
    for (const action of ["turn", "notice"] as const) {
      const outcome = await performAgentTurn(
        "conv-1",
        { action, senderId: "visitor-1", channel: "web" },
        deps,
      );
      expect(outcome).toEqual({ replied: false, reason: "human_owned" });
    }
    expect(deps.runTurn).not.toHaveBeenCalled();
    expect(deps.chargeExtra).not.toHaveBeenCalled();
    expect(deps.storeReply).not.toHaveBeenCalled();
  });

  test("a conversation deleted after the decision is skipped", async () => {
    const deps = setup(null);
    const outcome = await performAgentTurn(
      "conv-1",
      { action: "turn", senderId: "visitor-1", channel: "web" },
      deps,
    );
    expect(outcome).toEqual({ replied: false, reason: "no_conversation" });
    expect(deps.runTurn).not.toHaveBeenCalled();
  });

  test("the English notice is used for English text", async () => {
    const deps = setup(web);
    await performAgentTurn(
      "conv-1",
      { action: "notice", senderId: "visitor-1", channel: "web" },
      deps,
    );
    expect(deps.storeReply).toHaveBeenCalledWith(
      "conv-1",
      OVER_BUDGET.en,
      "web",
    );
  });
});

describe("busy notice", () => {
  const slowTurn = (ms: number, over: Partial<AgentTurnResult> = {}) =>
    vi.fn(
      () =>
        new Promise<AgentTurnResult>((resolve) =>
          setTimeout(() => resolve(turnResult(over)), ms),
        ),
    );
  const decision = {
    action: "turn" as const,
    senderId: "201001234567",
    channel: "whatsapp" as const,
  };
  const arabic = { ...whatsapp, lastCustomerText: "عايز موقع لشركتي" };

  test("a slow turn sends the busy notice first, then the reply", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const deps = setup(arabic, {
      runTurn: slowTurn(40),
      getBusyNoticeAfterMs: async () => 5,
    });
    const outcome = await performAgentTurn("conv-1", decision, deps);
    expect(outcome).toEqual({ replied: true, kind: "turn", extraCalls: 0 });
    expect(deps.claimBusyNotice).toHaveBeenCalledWith("conv-1");
    expect(deps.storeReply).toHaveBeenCalledTimes(2);
    expect(deps.storeReply).toHaveBeenNthCalledWith(
      1,
      "conv-1",
      BUSY.ar,
      "whatsapp",
    );
    expect(deps.storeReply).toHaveBeenNthCalledWith(
      2,
      "conv-1",
      "Sure!",
      "whatsapp",
    );
    info.mockRestore();
  });

  test("a fast turn sends no notice", async () => {
    const deps = setup(whatsapp, { getBusyNoticeAfterMs: async () => 1_000 });
    await performAgentTurn("conv-1", decision, deps);
    expect(deps.claimBusyNotice).not.toHaveBeenCalled();
    expect(deps.storeReply).toHaveBeenCalledTimes(1);
  });

  test("no second notice while one went out recently", async () => {
    const deps = setup(whatsapp, {
      runTurn: slowTurn(40),
      getBusyNoticeAfterMs: async () => 5,
      claimBusyNotice: vi.fn(async () => false),
    });
    await performAgentTurn("conv-1", decision, deps);
    expect(deps.storeReply).toHaveBeenCalledTimes(1);
    expect(deps.storeReply).toHaveBeenCalledWith("conv-1", "Sure!", "whatsapp");
  });

  test("a failed notice does not fail the turn", async () => {
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const storeReply = vi
      .fn(
        async (_id: string, _body: string, _channel: "whatsapp" | "web") =>
          undefined,
      )
      .mockRejectedValueOnce(new Error("db down"));
    const deps = setup(whatsapp, {
      runTurn: slowTurn(40),
      getBusyNoticeAfterMs: async () => 5,
      storeReply,
    });
    const outcome = await performAgentTurn("conv-1", decision, deps);
    expect(outcome).toMatchObject({ replied: true, kind: "turn" });
    expect(storeReply).toHaveBeenLastCalledWith("conv-1", "Sure!", "whatsapp");
    error.mockRestore();
  });

  test("a slow turn that sends nothing still only sent the notice", async () => {
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    const deps = setup(whatsapp, {
      runTurn: slowTurn(40, { reply: null, outcome: "no_reply" }),
      getBusyNoticeAfterMs: async () => 5,
    });
    const outcome = await performAgentTurn("conv-1", decision, deps);
    expect(outcome).toEqual({ replied: false, reason: "no_reply" });
    expect(deps.storeReply).toHaveBeenCalledTimes(1);
    expect(deps.storeReply).toHaveBeenCalledWith("conv-1", BUSY.en, "whatsapp");
  });
});
