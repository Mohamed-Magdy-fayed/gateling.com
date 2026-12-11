import { describe, expect, test } from "vitest";

import { buildOwnerAlert, formatCairoTime } from "./owner-alert";

const booked = {
  kind: "booked" as const,
  source: "whatsapp" as const,
  leadId: "lead-1",
  leadName: "Lead Name",
  leadPhone: "+201000000009",
  details: {
    name: "Mohamed <Magdy>",
    whatsappPhone: "+201000000002",
    need: "A clinic booking system",
    preferredTimes: null,
  },
  // 18:00 UTC is 20:00 in Cairo (UTC+2 in December)
  startsAt: new Date("2026-12-12T18:00:00Z"),
  recordedAt: new Date("2026-12-11T09:30:00Z"),
  baseUrl: "https://gateling.com/",
};

describe("formatCairoTime", () => {
  test("shows the time in Cairo, labelled", () => {
    expect(formatCairoTime(new Date("2026-12-12T18:00:00Z"))).toBe(
      "Sat, 12 Dec 2026, 20:00 (Cairo time)",
    );
  });
});

describe("buildOwnerAlert", () => {
  test("a booking: who, when in Cairo time, phone, need and the links", () => {
    const alert = buildOwnerAlert(booked);
    expect(alert.subject).toBe(
      "New consultation booked via WhatsApp: Mohamed <Magdy>, Sat, 12 Dec 2026, 20:00 (Cairo time)",
    );
    expect(alert.html).toContain("Mohamed &lt;Magdy&gt;");
    expect(alert.html).not.toContain("<Magdy>");
    expect(alert.html).toContain("Sat, 12 Dec 2026, 20:00 (Cairo time)");
    expect(alert.html).toContain("+201000000002");
    expect(alert.html).toContain("A clinic booking system");
    expect(alert.html).toContain("https://gateling.com/sales/leads/lead-1");
    expect(alert.html).toContain("https://gateling.com/bookings");

    expect(alert.whatsappText).toBe(
      [
        "New consultation booked (WhatsApp)",
        "Who: Mohamed <Magdy>",
        "When: Sat, 12 Dec 2026, 20:00 (Cairo time)",
        "Phone: +201000000002",
        "Need: A clinic booking system",
        "https://gateling.com/sales/leads/lead-1",
      ].join("\n"),
    );
  });

  test("a site-chat booking says AI chat", () => {
    const alert = buildOwnerAlert({ ...booked, source: "ai_chat" });
    expect(alert.subject).toContain("via AI chat");
    expect(alert.whatsappText).toContain("(AI chat)");
  });

  test("a custom-time request shows the preferred times and books nothing", () => {
    const alert = buildOwnerAlert({
      ...booked,
      kind: "custom_time",
      startsAt: null,
      details: { ...booked.details, preferredTimes: "Friday after 9pm" },
    });
    expect(alert.subject).toBe(
      "Custom consultation time requested via WhatsApp: Mohamed <Magdy>",
    );
    expect(alert.html).toContain("Nothing was booked");
    expect(alert.html).toContain("Friday after 9pm");
    expect(alert.html).not.toContain("/bookings\"");
    expect(alert.whatsappText).toContain("Preferred: Friday after 9pm");
  });

  test("falls back to the lead when the notes are unreadable", () => {
    const alert = buildOwnerAlert({
      ...booked,
      source: null,
      details: {
        name: null,
        whatsappPhone: null,
        need: null,
        preferredTimes: null,
      },
    });
    expect(alert.whatsappText).toContain("Who: Lead Name");
    expect(alert.whatsappText).toContain("Phone: +201000000009");
    expect(alert.whatsappText).toContain("Need: Not given");
    expect(alert.subject).toContain("via the AI agent");
  });

  test("a long need is shortened in the WhatsApp text only", () => {
    const need = "x".repeat(1000);
    const alert = buildOwnerAlert({
      ...booked,
      details: { ...booked.details, need },
    });
    expect(alert.html).toContain(need);
    const needLine = alert.whatsappText
      .split("\n")
      .find((line) => line.startsWith("Need: "));
    expect(needLine?.length).toBeLessThanOrEqual(306);
  });
});
