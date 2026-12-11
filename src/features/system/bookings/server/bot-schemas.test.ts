import { describe, expect, it } from "vitest";

import {
  bookConsultationInput,
  listSlotsInput,
  requestCustomTimeInput,
} from "./bot-schemas";

const contact = {
  name: "Mona",
  whatsappPhone: "+20 112 386 2218",
  businessName: "Mona Atelier",
  need: "Booking system",
};

describe("bot input schemas", () => {
  it("defaults days to 7 and bounds it to 1-14", () => {
    expect(listSlotsInput.parse({}).days).toBe(7);
    expect(listSlotsInput.safeParse({ days: 0 }).success).toBe(false);
    expect(listSlotsInput.safeParse({ days: 15 }).success).toBe(false);
  });

  it("requires an ISO datetime with an offset", () => {
    const ok = bookConsultationInput.safeParse({
      ...contact,
      startsAt: "2026-12-11T19:00:00+02:00",
    });
    expect(ok.success).toBe(true);
    for (const startsAt of ["tomorrow 7pm", "2026-12-11T19:00:00", "2026-12-11"]) {
      expect(
        bookConsultationInput.safeParse({ ...contact, startsAt }).success,
      ).toBe(false);
    }
  });

  it("rejects bad phones, oversized and control-character text", () => {
    const startsAt = "2026-12-11T19:00:00+02:00";
    const bad = (patch: object) =>
      bookConsultationInput.safeParse({ ...contact, startsAt, ...patch }).success;
    expect(bad({ whatsappPhone: "12345" })).toBe(false);
    expect(bad({ whatsappPhone: "abc1234567890" })).toBe(false);
    expect(bad({ name: "A".repeat(256) })).toBe(false);
    expect(bad({ name: "Mona\u0000" })).toBe(false);
    expect(bad({ businessName: "" })).toBe(false);
    expect(bad({ need: "x".repeat(1001) })).toBe(false);
    expect(bad({ locale: "fr" })).toBe(false);
  });

  it("strips control characters from the free-text need but keeps newlines", () => {
    const parsed = requestCustomTimeInput.parse({
      ...contact,
      need: "line1\nline2\u0007",
      preferredTimes: ["Friday after 9pm"],
    });
    expect(parsed.need).toBe("line1\nline2");
  });

  it("limits preferred times to one to five short entries", () => {
    const parse = (preferredTimes: string[]) =>
      requestCustomTimeInput.safeParse({ ...contact, preferredTimes }).success;
    expect(parse([])).toBe(false);
    expect(parse(["a", "b", "c", "d", "e", "f"])).toBe(false);
    expect(parse(["x".repeat(201)])).toBe(false);
    expect(parse(["Sunday evening"])).toBe(true);
  });
});
