import { describe, expect, it } from "vitest";

import { phoneMatchTail } from "@/lib/phone";

import {
  demoBusyInterval,
  isOfferedSlot,
  offeredSlots,
  toBusinessIso,
} from "./bot-slots";
import type { BookingSettings } from "./settings";
import { computeAvailability } from "./slots";

const settings: BookingSettings = {
  enabled: true,
  windowStart: "19:00",
  windowEnd: "23:00",
  slotMinutes: 60, // the bot ignores this: it always uses 30-minute slots
  minNoticeHours: 4,
  maxDaysAhead: 14,
  meetingLink: null,
  timezone: "Africa/Cairo",
};

// 12:00 Cairo on Thursday 2026-12-10 (UTC+2 in winter).
const now = new Date("2026-12-10T10:00:00Z");

describe("offeredSlots", () => {
  it("caps each day at N, earliest first, as 30-minute Cairo slots", () => {
    const days = offeredSlots(settings, [], 3, now, 3);
    expect(days).toHaveLength(3);
    for (const day of days) expect(day.slots.length).toBeLessThanOrEqual(3);
    expect(days[0].date).toBe("2026-12-10");
    expect(days[0].slots).toEqual([
      "2026-12-10T19:00:00.000+02:00",
      "2026-12-10T19:30:00.000+02:00",
      "2026-12-10T20:00:00.000+02:00",
    ]);
  });

  it("never returns more than the cap, whatever the calendar holds", () => {
    for (const cap of [0, 1, 2, 5, 100]) {
      const days = offeredSlots(settings, [], cap, now);
      const most = Math.max(0, ...days.map((d) => d.slots.length));
      expect(most).toBeLessThanOrEqual(Math.min(cap, 8));
    }
    expect(offeredSlots(settings, [], 0, now)).toEqual([]);
  });

  it("clamps the horizon to 14 days and at least 1", () => {
    expect(offeredSlots(settings, [], 3, now, 99).length).toBeLessThanOrEqual(
      14,
    );
    expect(offeredSlots(settings, [], 3, now, 0)).toHaveLength(1);
  });

  it("skips busy time and leaves out days with nothing open", () => {
    const wholeEvening = {
      startsAt: new Date("2026-12-10T17:00:00Z"), // 19:00 Cairo
      endsAt: new Date("2026-12-10T21:00:00Z"), // 23:00 Cairo
    };
    const days = offeredSlots(settings, [wholeEvening], 3, now, 2);
    expect(days.map((d) => d.date)).toEqual(["2026-12-11"]);
  });
});

describe("demos as busy time", () => {
  it("a sales demo (no duration) holds 45 minutes, a bot consultation 30", () => {
    const start = new Date("2026-12-10T17:00:00Z");
    expect(demoBusyInterval(start, null).endsAt.toISOString()).toBe(
      "2026-12-10T17:45:00.000Z",
    );
    expect(demoBusyInterval(start, 30).endsAt.toISOString()).toBe(
      "2026-12-10T17:30:00.000Z",
    );
  });

  it("removes every overlapped slot from website and bot availability", () => {
    // 19:00 Cairo demo of 45 minutes overlaps the 19:00 and 19:30 slots.
    const demo = demoBusyInterval(new Date("2026-12-10T17:00:00Z"), null);
    const website = computeAvailability({ ...settings, slotMinutes: 30 }, [demo], now);
    expect(website[0].slots).not.toContain("2026-12-10T17:00:00.000Z");
    expect(website[0].slots).not.toContain("2026-12-10T17:30:00.000Z");
    expect(website[0].slots).toContain("2026-12-10T18:00:00.000Z");

    const bot = offeredSlots(settings, [demo], 3, now, 1);
    expect(bot[0].slots[0]).toBe("2026-12-10T20:00:00.000+02:00");
  });
});

describe("isOfferedSlot", () => {
  const first = new Date("2026-12-10T17:00:00Z");

  it("accepts a slot the tool would show", () => {
    expect(isOfferedSlot(first, settings, [], 3, now)).toBe(true);
  });

  it("refuses a free slot beyond the daily cap", () => {
    const fourth = new Date("2026-12-10T18:30:00Z");
    expect(isOfferedSlot(fourth, settings, [], 3, now)).toBe(false);
    expect(isOfferedSlot(fourth, settings, [], 4, now)).toBe(true);
  });

  it("refuses off-grid, past, too-soon and busy times", () => {
    expect(isOfferedSlot(new Date("2026-12-10T17:10:00Z"), settings, [], 3, now)).toBe(false);
    expect(isOfferedSlot(new Date("2026-12-09T17:00:00Z"), settings, [], 3, now)).toBe(false);
    expect(isOfferedSlot(first, settings, [], 3, new Date("2026-12-10T16:00:00Z"))).toBe(false);
    expect(
      isOfferedSlot(first, settings, [demoBusyInterval(first, 30)], 3, now),
    ).toBe(false);
  });

  it("keeps an offered slot offered after another one is booked", () => {
    const third = new Date("2026-12-10T18:00:00Z");
    const bookedFirst = [demoBusyInterval(first, 30)];
    expect(isOfferedSlot(third, settings, [], 3, now)).toBe(true);
    expect(isOfferedSlot(third, settings, bookedFirst, 3, now)).toBe(true);
  });
});

describe("toBusinessIso", () => {
  it("writes the Cairo offset, not Z", () => {
    expect(toBusinessIso(new Date("2026-12-10T17:00:00Z"), "Africa/Cairo")).toBe(
      "2026-12-10T19:00:00.000+02:00",
    );
  });
});

describe("phoneMatchTail", () => {
  it("is the last ten digits whatever the format", () => {
    expect(phoneMatchTail("0112 386 2218")).toBe("1123862218");
    expect(phoneMatchTail("+20 11 2386 2218")).toBe("1123862218");
    expect(phoneMatchTail("123")).toBeNull();
  });
});
