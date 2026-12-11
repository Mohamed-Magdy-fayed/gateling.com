import { beforeEach, describe, expect, test, vi } from "vitest";

import { fakeStep, handlerOf, queuedChain } from "@/test/inngest-harness";

const mocks = vi.hoisted(() => ({
  selects: [] as unknown[][],
  conversation: null as null | { channel: string; waId: string | null },
  updates: [] as Array<Record<string, unknown>>,
  sendWhatsAppText: vi.fn(async () => ({
    ok: true as const,
    messageId: "wamid.OUT",
  })),
}));

vi.mock("@/env/server", () => ({ env: {} }));
vi.mock("@/drizzle", () => ({
  db: {
    select: () => queuedChain(mocks.selects)(),
    query: {
      InboxConversationsTable: {
        findFirst: async () => mocks.conversation,
      },
    },
    update: () => ({
      set: (values: Record<string, unknown>) => ({
        where: async () => {
          mocks.updates.push(values);
        },
      }),
    }),
  },
}));
vi.mock("@/integrations/whatsapp/cloud-api", () => ({
  sendWhatsAppText: mocks.sendWhatsAppText,
  describeSendFailure: () => "failed",
}));

import {
  isTakenOver,
  onInboxOutboundRequested,
  TAKEN_OVER_ERROR,
} from "./inbox-outbound";

const handler = handlerOf(onInboxOutboundRequested);
const event = { data: { messageId: "msg-1" } };

const loaded = (sender: string, owner: string) => [
  {
    id: "msg-1",
    delivery: "pending",
    conversationId: "conv-1",
    sender,
    owner,
  },
];
const toSend = (sender: string, owner: string) => [
  { body: "Here are three times", sender, owner },
];

beforeEach(() => {
  mocks.selects.length = 0;
  mocks.updates.length = 0;
  mocks.conversation = { channel: "whatsapp", waId: "201000000001" };
  mocks.sendWhatsAppText.mockClear();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

describe("isTakenOver", () => {
  test("only an agent reply in a human-owned chat is held back", () => {
    expect(isTakenOver("ai", "human")).toBe(true);
    expect(isTakenOver("ai", "ai")).toBe(false);
    expect(isTakenOver("admin", "human")).toBe(false);
  });
});

describe("onInboxOutboundRequested", () => {
  test("an agent reply in a chat taken over before sending is failed, not sent", async () => {
    mocks.selects.push(loaded("ai", "human"));
    const step = fakeStep();
    const result = await handler({ event, step });

    expect(result).toEqual({ sent: false, code: TAKEN_OVER_ERROR });
    expect(mocks.sendWhatsAppText).not.toHaveBeenCalled();
    expect(mocks.updates).toEqual([
      { delivery: "failed", error: TAKEN_OVER_ERROR },
    ]);
    expect(step.ids).toEqual(["load", "record-taken-over"]);
  });

  test("a takeover between loading and sending still stops the send", async () => {
    mocks.selects.push(loaded("ai", "ai"), toSend("ai", "human"));
    const result = await handler({ event, step: fakeStep() });

    expect(mocks.sendWhatsAppText).not.toHaveBeenCalled();
    expect(mocks.updates).toEqual([
      { delivery: "failed", error: TAKEN_OVER_ERROR },
    ]);
    expect(result).toEqual({ sent: false, code: null });
  });

  test("a web agent reply in a taken-over chat is failed too", async () => {
    mocks.conversation = { channel: "web", waId: null };
    mocks.selects.push(loaded("ai", "human"));
    await handler({ event, step: fakeStep() });
    expect(mocks.updates).toEqual([
      { delivery: "failed", error: TAKEN_OVER_ERROR },
    ]);
  });

  test("a teammate's reply in their own chat is sent", async () => {
    mocks.selects.push(loaded("admin", "human"), toSend("admin", "human"));
    const result = await handler({ event, step: fakeStep() });

    expect(mocks.sendWhatsAppText).toHaveBeenCalledWith(
      "201000000001",
      "Here are three times",
    );
    expect(result).toEqual({ sent: true });
    expect(mocks.updates).toEqual([
      { delivery: "sent", waMessageId: "wamid.OUT", error: null },
    ]);
  });

  test("an agent reply in an AI-owned chat is sent", async () => {
    mocks.selects.push(loaded("ai", "ai"), toSend("ai", "ai"));
    expect(await handler({ event, step: fakeStep() })).toEqual({ sent: true });
    expect(mocks.sendWhatsAppText).toHaveBeenCalledTimes(1);
  });
});
