import { describe, expect, test } from "vitest";

import {
  AGENT_BOOKED_OUTCOME,
  agentBookingSourceOf,
  formatClientDetails,
  LEGACY_AGENT_BOOKED_OUTCOME,
  parseClientDetails,
} from "./agent-booking";

const CLIENT = {
  name: "Mohamed Magdy",
  businessName: "Not provided",
  whatsappPhone: "+201000000002",
  need: "A booking system / for my clinic\nwith reminders",
};

describe("agent booking source", () => {
  test("the outcome tells WhatsApp from the site chat", () => {
    expect(agentBookingSourceOf(AGENT_BOOKED_OUTCOME.whatsapp)).toBe(
      "whatsapp",
    );
    expect(agentBookingSourceOf(AGENT_BOOKED_OUTCOME.ai_chat)).toBe("ai_chat");
  });

  test("bookings made before the source was recorded are site-chat bookings", () => {
    expect(agentBookingSourceOf(LEGACY_AGENT_BOOKED_OUTCOME)).toBe("ai_chat");
    expect(agentBookingSourceOf(null)).toBe("ai_chat");
  });
});

describe("client details", () => {
  test("round-trips what the booking service writes, need last and multi-line", () => {
    const notes = formatClientDetails(CLIENT, [
      "Booked by the AI agent in WhatsApp (30 min).",
      "Language: en",
    ]);
    expect(parseClientDetails(notes)).toEqual({
      name: "Mohamed Magdy",
      whatsappPhone: "+201000000002",
      need: "A booking system / for my clinic\nwith reminders",
      preferredTimes: null,
    });
  });

  test("reads the preferred times of a custom-time request", () => {
    const notes = formatClientDetails(CLIENT, [
      "Asked for a custom consultation time. Nothing was booked.",
      "Preferred times: Friday after 9pm | Saturday",
    ]);
    expect(parseClientDetails(notes).preferredTimes).toBe(
      "Friday after 9pm | Saturday",
    );
  });

  test("reads the production row's legacy notes", () => {
    const legacy =
      "Booked by the WhatsApp booking bot (30 min).\nLanguage: ar\nName: Website visitor\nBusiness: Not provided\nWhatsApp: +201000000002\nNeed: عايز موقع";
    expect(parseClientDetails(legacy)).toMatchObject({
      name: "Website visitor",
      whatsappPhone: "+201000000002",
      need: "عايز موقع",
    });
  });

  test("a line that merely mentions a label is not mistaken for it", () => {
    const notes = formatClientDetails(
      { ...CLIENT, need: "Name: my shop\nWhatsApp: please call" },
      [],
    );
    expect(parseClientDetails(notes)).toMatchObject({
      name: "Mohamed Magdy",
      whatsappPhone: "+201000000002",
      need: "Name: my shop\nWhatsApp: please call",
    });
  });

  test("missing notes yield nulls", () => {
    expect(parseClientDetails(null)).toEqual({
      name: null,
      whatsappPhone: null,
      need: null,
      preferredTimes: null,
    });
  });
});
