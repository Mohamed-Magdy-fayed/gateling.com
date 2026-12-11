import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  recordAgentMessage: vi.fn(async () => ({ id: "out-1" })),
  sendEventSafely: vi.fn(async () => true),
}));
vi.mock("@/features/system/inbox/server/service", () => ({
  recordAgentMessage: mocks.recordAgentMessage,
}));
vi.mock("@/integrations/inngest/send", () => ({
  sendEventSafely: mocks.sendEventSafely,
}));

import { storeAgentReply } from "./store-reply";

beforeEach(() => {
  mocks.recordAgentMessage.mockClear();
  mocks.sendEventSafely.mockClear();
});

describe("storeAgentReply", () => {
  test("a WhatsApp reply is stored as an ai message and handed to the Cloud API sender", async () => {
    await storeAgentReply("conv-1", "Here are three times…", "whatsapp");
    expect(mocks.recordAgentMessage).toHaveBeenCalledWith({
      conversationId: "conv-1",
      body: "Here are three times…",
      channel: "whatsapp",
    });
    expect(mocks.sendEventSafely).toHaveBeenCalledTimes(1);
    const [payload] = mocks.sendEventSafely.mock.calls[0] as unknown as [
      { name: string; data: unknown },
    ];
    expect(payload.name).toBe("inbox/outbound.requested");
    expect(payload.data).toEqual({ messageId: "out-1" });
  });

  test("a web reply needs no carrier", async () => {
    await storeAgentReply("conv-1", "Hi", "web");
    expect(mocks.recordAgentMessage).toHaveBeenCalledTimes(1);
    expect(mocks.sendEventSafely).not.toHaveBeenCalled();
  });
});
