import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  logActivityInTx: vi.fn(async () => ({ activityId: "act-1" })),
  sendEventSafely: vi.fn(async () => true),
}));

vi.mock("./bot-rate-limit", () => ({ overPhoneBudget: async () => false }));
vi.mock("./booking-lock", () => ({ lockBookingWrites: async () => undefined }));
vi.mock("./busy", () => ({
  getBusyIntervals: async () => [],
  getScheduledDemos: async () => [],
}));
vi.mock("../lib/settings", () => ({
  getBookingSettings: async () => ({ enabled: true, timezone: "Africa/Cairo" }),
}));
vi.mock("../lib/bot-slots", () => ({
  isOfferedSlot: () => true,
  offeredSlots: () => [],
  toBusinessIso: (date: Date) => date.toISOString(),
}));
vi.mock("@/features/system/inbox/server/phone-match", () => ({
  leadPhoneTailMatches: () => undefined,
}));
vi.mock("@/features/system/sales/server/service", () => ({
  logActivityInTx: mocks.logActivityInTx,
}));
vi.mock("@/integrations/inngest/send", () => ({
  sendEventSafely: mocks.sendEventSafely,
}));

import {
  AGENT_BOOKED_OUTCOME,
  AGENT_CUSTOM_TIME_OUTCOME,
  parseClientDetails,
} from "../lib/agent-booking";
import { bookConsultation, requestCustomTime } from "./bot-service";

/** A query chain that resolves to `rows` whatever is chained on it. */
function chain(rows: unknown[]): unknown {
  const proxy: unknown = new Proxy(() => {}, {
    get: (_target, prop) =>
      prop === "then"
        ? (resolve: (value: unknown) => void) => resolve(rows)
        : () => proxy,
    apply: () => proxy,
  });
  return proxy;
}

// One existing prospect matches the phone, so no lead is created.
const tx = { select: () => chain([{ id: "lead-1", kind: "prospect" }]) };
const db = {
  transaction: async (run: (t: typeof tx) => Promise<unknown>) => run(tx),
} as never;

const CLIENT = {
  name: "Mohamed Magdy",
  whatsappPhone: "+201000000002",
  businessName: "Not provided",
  need: "A clinic booking system",
};

type SentEvent = { name: string; data: Record<string, unknown> };
const sentEvents = () =>
  mocks.sendEventSafely.mock.calls.map(
    (call) => (call as unknown as [SentEvent])[0],
  );

beforeEach(() => {
  mocks.logActivityInTx.mockClear();
  mocks.sendEventSafely.mockClear();
});

describe("bookConsultation", () => {
  const NOW = new Date("2026-12-11T10:00:00Z");
  const startsAt = "2026-12-12T18:00:00.000Z";

  test("records the source on the demo activity and alerts the owner once", async () => {
    const booked = await bookConsultation(
      db,
      "system:site-agent",
      { ...CLIENT, startsAt, locale: "en" },
      "whatsapp",
      NOW,
    );
    expect(booked).toEqual({ startsAt, durationMinutes: 30 });

    expect(mocks.logActivityInTx).toHaveBeenCalledTimes(1);
    const [, activity, actor] = mocks.logActivityInTx.mock
      .calls[0] as unknown as [
      unknown,
      { type: string; outcome: string; notes: string; nextActionAt: Date },
      string,
    ];
    expect(actor).toBe("system:site-agent");
    expect(activity.type).toBe("demo_scheduled");
    expect(activity.outcome).toBe(AGENT_BOOKED_OUTCOME.whatsapp);
    expect(activity.nextActionAt.toISOString()).toBe(startsAt);
    expect(parseClientDetails(activity.notes)).toMatchObject({
      name: "Mohamed Magdy",
      whatsappPhone: "+201000000002",
      need: "A clinic booking system",
    });

    // The Meetings room job as before, plus exactly one owner alert.
    expect(sentEvents().map((event) => event.name)).toEqual([
      "lead/demo-scheduled",
      "lead/consultation-booked",
    ]);
    expect(sentEvents()[1].data).toEqual({
      leadId: "lead-1",
      activityId: "act-1",
      source: "whatsapp",
    });
  });

  test("a site-chat booking is marked as AI chat", async () => {
    await bookConsultation(
      db,
      "system:site-agent",
      { ...CLIENT, startsAt },
      "ai_chat",
      NOW,
    );
    const [, activity] = mocks.logActivityInTx.mock.calls[0] as unknown as [
      unknown,
      { outcome: string },
    ];
    expect(activity.outcome).toBe(AGENT_BOOKED_OUTCOME.ai_chat);
    expect(sentEvents()[1].data).toMatchObject({ source: "ai_chat" });
  });
});

describe("requestCustomTime", () => {
  test("records the request with its source and sends one owner alert", async () => {
    await requestCustomTime(
      db,
      "system:site-agent",
      { ...CLIENT, preferredTimes: ["Friday after 9pm"] },
      "whatsapp",
    );
    const [, activity] = mocks.logActivityInTx.mock.calls[0] as unknown as [
      unknown,
      { type: string; outcome: string; notes: string },
    ];
    expect(activity.type).toBe("note");
    expect(activity.outcome).toBe(AGENT_CUSTOM_TIME_OUTCOME.whatsapp);
    expect(parseClientDetails(activity.notes).preferredTimes).toBe(
      "Friday after 9pm",
    );
    expect(
      sentEvents().map(({ name, data }) => ({ name, data })),
    ).toEqual([
      {
        name: "lead/custom-time-requested",
        data: { leadId: "lead-1", activityId: "act-1", source: "whatsapp" },
      },
    ]);
  });
});

describe("a new lead's source follows the channel", () => {
  // No lead matches the phone, so one is created; its values are captured.
  function newLeadDb() {
    const inserted: Array<Record<string, unknown>> = [];
    const newTx = {
      select: () => chain([]),
      insert: () => ({
        values: (values: Record<string, unknown>) => {
          inserted.push(values);
          return { returning: async () => [{ id: "lead-new" }] };
        },
      }),
    };
    const newDb = {
      transaction: async (run: (t: typeof newTx) => Promise<unknown>) =>
        run(newTx),
    } as never;
    return { newDb, inserted };
  }

  test("a site-chat booking creates a site_agent lead", async () => {
    const { newDb, inserted } = newLeadDb();
    await bookConsultation(
      newDb,
      "system:site-agent",
      { ...CLIENT, startsAt: "2026-12-12T18:00:00.000Z" },
      "ai_chat",
      new Date("2026-12-11T10:00:00Z"),
    );
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({ source: "site_agent" });
  });

  test("a WhatsApp custom-time request keeps whatsapp_bot", async () => {
    const { newDb, inserted } = newLeadDb();
    await requestCustomTime(
      newDb,
      "system:site-agent",
      { ...CLIENT, preferredTimes: ["Friday"] },
      "whatsapp",
    );
    expect(inserted[0]).toMatchObject({ source: "whatsapp_bot" });
  });

  test("a site-chat custom-time request creates a site_agent lead", async () => {
    const { newDb, inserted } = newLeadDb();
    await requestCustomTime(
      newDb,
      "system:site-agent",
      { ...CLIENT, preferredTimes: ["Friday"] },
      "ai_chat",
    );
    expect(inserted[0]).toMatchObject({ source: "site_agent" });
  });
});
