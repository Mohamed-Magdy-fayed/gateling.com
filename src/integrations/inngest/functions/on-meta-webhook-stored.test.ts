import { beforeEach, describe, expect, test, vi } from "vitest";

import { fakeStep, handlerOf } from "@/test/inngest-harness";

const OWNER = "201123862218";
const CUSTOMER = "201000000001";

const mocks = vi.hoisted(() => ({
  ownerNumber: null as string | null,
  switchOn: true,
  parsed: {
    inbound: [] as Array<{ waMessageId: string; waId: string }>,
    statuses: [] as unknown[],
  },
  ingestInbound: vi.fn(),
  applyStatus: vi.fn(async () => undefined),
  intake: vi.fn(async () => ({ outcome: "queued" })),
  fetch: vi.fn(async () => new Response(null, { status: 200 })),
}));

vi.mock("@/env/server", () => ({
  env: { HERMES_WEBHOOK_URL: "https://hermes.test/hook", META_APP_SECRET: "x" },
}));
vi.mock("@/drizzle", () => ({
  db: {
    query: {
      WebhookEventsTable: {
        findFirst: async () => ({
          id: "evt-1",
          processedAt: null,
          payload: { object: "whatsapp_business_account", entry: [] },
        }),
      },
    },
    update: () => ({ set: () => ({ where: async () => undefined }) }),
  },
}));
vi.mock("@/features/system/bookings/server/owner-alert", () => ({
  getOwnerWhatsAppNumber: () => mocks.ownerNumber,
}));
vi.mock("@/features/system/agent/server/whatsapp-intake-deps", () => ({
  isAgentOnWhatsAppEnabled: async () => mocks.switchOn,
  whatsappIntakeDeps: {},
}));
vi.mock("@/features/system/agent/server/whatsapp-intake", () => ({
  intakeWhatsAppMessage: mocks.intake,
}));
vi.mock("@/features/system/inbox/server/parse-delivery", () => ({
  parseWhatsAppDelivery: () => mocks.parsed,
}));
vi.mock("@/features/system/inbox/server/service", () => ({
  ingestInbound: mocks.ingestInbound,
  applyStatus: mocks.applyStatus,
}));
vi.mock("@/integrations/meta/webhook", () => ({
  signMetaWebhook: () => "sha256=test",
}));

import { onMetaWebhookStored } from "./on-meta-webhook-stored";

const handler = handlerOf(onMetaWebhookStored);
const event = { data: { webhookEventId: "evt-1" } };

beforeEach(() => {
  vi.restoreAllMocks();
  mocks.ownerNumber = OWNER;
  mocks.switchOn = true;
  mocks.parsed = {
    inbound: [
      { waMessageId: "wamid.C", waId: CUSTOMER },
      { waMessageId: "wamid.O", waId: OWNER },
    ],
    statuses: [],
  };
  mocks.ingestInbound.mockReset().mockImplementation(async (message) => ({
    conversationId: `conv-${message.waId}`,
    owner: "ai",
    messageInserted: true,
    messageId: `id-${message.waMessageId}`,
  }));
  mocks.applyStatus.mockClear();
  mocks.intake.mockClear();
  mocks.fetch
    .mockReset()
    .mockImplementation(async () => new Response(null, { status: 200 }));
  vi.stubGlobal("fetch", mocks.fetch);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

describe("onMetaWebhookStored", () => {
  test("each message is ingested in its own step; receipts get their own step after", async () => {
    mocks.parsed.statuses = [{ waMessageId: "wamid.X", status: "read" }];
    const step = fakeStep();
    await handler({ event, step });
    expect(step.ids.slice(0, 5)).toEqual([
      "check-processed",
      "agent-switch",
      "ingest-wamid.C",
      "ingest-wamid.O",
      "apply-statuses",
    ]);
    expect(mocks.applyStatus).toHaveBeenCalledTimes(1);
  });

  test("customer intake runs before the Hermes forward, so a Hermes outage cannot hold it back", async () => {
    mocks.fetch.mockImplementation(
      async () => new Response(null, { status: 502 }),
    );
    const step = fakeStep();
    await expect(handler({ event, step })).rejects.toThrow("Hermes answered 502");
    expect(mocks.intake).toHaveBeenCalledWith("id-wamid.C", {});
    expect(step.ids.indexOf("agent-intake-id-wamid.C")).toBeLessThan(
      step.ids.indexOf("forward-to-hermes"),
    );
  });

  test("with no owner number the agent is off: everything AI-owned goes to Hermes, with one warning", async () => {
    mocks.ownerNumber = null;
    const step = fakeStep();
    const result = await handler({ event, step });

    expect(mocks.intake).not.toHaveBeenCalled();
    expect(result).toMatchObject({ forwarded: true, toHermes: 2, toAgent: [] });
    // The whole delivery is forwarded, as in the legacy mode.
    const [, init] = mocks.fetch.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(JSON.parse(String(init.body))).toEqual({
      object: "whatsapp_business_account",
      entry: [],
    });
    const warnings = vi
      .mocked(console.warn)
      .mock.calls.filter(([text]) => String(text).includes("[agent]"));
    expect(warnings).toEqual([
      [
        "[agent] whatsapp agent off for this delivery",
        { webhookEventId: "evt-1", code: "owner_number_missing" },
      ],
    ]);
  });

  test("with the owner number set, the owner goes to Hermes and the customer to the agent", async () => {
    const result = await handler({ event, step: fakeStep() });
    expect(result).toMatchObject({
      forwarded: true,
      toHermes: 1,
      toAgent: ["queued"],
    });
    expect(console.warn).not.toHaveBeenCalled();
  });
});
