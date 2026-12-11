import { describe, expect, test } from "vitest";

import {
  agentBookingStatus,
  type RawBookingListRow,
  toBookingListRow,
} from "./booking-list";

const raw: RawBookingListRow = {
  id: "b-1",
  source: "form",
  leadId: null,
  name: "Form User",
  email: "form@example.test",
  phone: "+201000000001",
  startsAt: new Date("2026-12-20T17:00:00Z"),
  endsAt: new Date("2026-12-20T17:30:00Z"),
  timezone: "Europe/Berlin",
  status: "confirmed",
  note: "form note",
  meetingCode: "abc",
  createdAt: new Date("2026-12-10T10:00:00Z"),
};

describe("toBookingListRow", () => {
  test("a website booking keeps its own fields", () => {
    expect(toBookingListRow(raw, "Africa/Cairo")).toEqual({
      id: "b-1",
      source: "form",
      leadId: null,
      name: "Form User",
      email: "form@example.test",
      phone: "+201000000001",
      startsAt: raw.startsAt,
      endsAt: raw.endsAt,
      timezone: "Europe/Berlin",
      status: "confirmed",
      customerNote: "form note",
      meetingCode: "abc",
      createdAt: raw.createdAt,
    });
  });

  test("an agent booking shows the need, the booked number and the business timezone", () => {
    const row = toBookingListRow(
      {
        ...raw,
        id: "act-1",
        source: "whatsapp",
        leadId: "lead-1",
        name: "Mohamed Magdy",
        email: null,
        phone: "+20 100 000 0009",
        // postgres-js hands raw timestamps back as strings
        startsAt: "2026-12-12 18:00:00+00",
        endsAt: "2026-12-12 18:30:00+00",
        createdAt: "2026-12-11 09:00:00.123+00",
        timezone: null,
        meetingCode: null,
        note: "Booked by the AI agent in WhatsApp (30 min).\nName: Mohamed Magdy\nBusiness: Not provided\nWhatsApp: +201000000002\nNeed: a clinic booking system",
      },
      "Africa/Cairo",
    );
    expect(row).toMatchObject({
      source: "whatsapp",
      leadId: "lead-1",
      email: null,
      phone: "+201000000002",
      timezone: "Africa/Cairo",
      customerNote: "a clinic booking system",
      status: "confirmed",
    });
    expect(row.startsAt.toISOString()).toBe("2026-12-12T18:00:00.000Z");
    expect(row.endsAt.toISOString()).toBe("2026-12-12T18:30:00.000Z");
    expect(row.createdAt.toISOString()).toBe("2026-12-11T09:00:00.123Z");
  });

  test("an agent booking without readable notes falls back to the lead's phone", () => {
    const row = toBookingListRow(
      { ...raw, source: "ai_chat", note: null, phone: "+201000000003" },
      "Africa/Cairo",
    );
    expect(row.phone).toBe("+201000000003");
    expect(row.customerNote).toBeNull();
  });

  test("unknown sources and statuses never leak through", () => {
    const row = toBookingListRow(
      { ...raw, source: "weird", status: "weird" },
      "Africa/Cairo",
    );
    expect(row.source).toBe("form");
    expect(row.status).toBe("confirmed");
  });
});

describe("agentBookingStatus", () => {
  test("the current demo of a demo_scheduled lead is confirmed", () => {
    expect(
      agentBookingStatus({
        isLatestDemo: true,
        pipelineStatus: "demo_scheduled",
      }),
    ).toBe("confirmed");
  });

  test("a demo that happened is completed", () => {
    expect(
      agentBookingStatus({ isLatestDemo: true, pipelineStatus: "demo_done" }),
    ).toBe("completed");
    expect(
      agentBookingStatus({ isLatestDemo: true, pipelineStatus: "won" }),
    ).toBe("completed");
  });

  test("a superseded or abandoned demo is cancelled", () => {
    expect(
      agentBookingStatus({
        isLatestDemo: false,
        pipelineStatus: "demo_scheduled",
      }),
    ).toBe("cancelled");
    expect(
      agentBookingStatus({ isLatestDemo: true, pipelineStatus: "lost" }),
    ).toBe("cancelled");
  });
});
